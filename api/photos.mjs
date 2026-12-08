import parseWebUrl from "../js/web-url.js";

const wikimediaAgent = "SmartTripPlanner/1.0 (local student travel planner)";
const photoHosts = ["upload.wikimedia.org", "thumb.wikimedia.org"];
const flickrLicenses = { by: "CC BY", "by-sa": "CC BY-SA", cc0: "CC0", pdm: "Public Domain Mark" };

// Commons can supply a file title with or without the namespace prefix.
export function photoFileName(value) {
  const file = typeof value === "string" ? value.trim().replace(/^File:/i, "") : "";
  if (!file || file.length > 255 || /[\x00-\x1f\x7f|<>]/.test(file)) return "";
  return /\.(?:jpe?g|png|webp)$/i.test(file) ? file : "";
}

export function photoItemId(value) {
  return /^Q[1-9]\d{0,14}$/.test(value ?? "") ? value : "";
}

async function query(url, params, signal, fetchUpstream) {
  const endpoint = new URL(url);
  endpoint.search = new URLSearchParams({ format: "json", formatversion: "2", ...params });
  const response = await fetchUpstream(endpoint, {
    headers: { "User-Agent": wikimediaAgent },
    signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
    redirect: "error",
  });
  if (!response.ok) throw new Error("Wikimedia request failed");
  return response.json();
}

// Commons credits may contain markup, but the UI displays plain attribution.
function textOnly(value) {
  return typeof value === "string" ? value.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim().slice(0, 180) : "";
}

function fromHost(value, hosts) {
  const url = parseWebUrl(value);
  return url?.protocol === "https:" && hosts.includes(url.hostname) ? url.href : "";
}

async function commonsPhoto(file, signal, fetchUpstream) {
  const payload = await query("https://commons.wikimedia.org/w/api.php", {
    action: "query", titles: `File:${file}`, redirects: "1",
    prop: "imageinfo", iiprop: "url|extmetadata", iiurlwidth: "500",
    iiextmetadatafilter: "Artist|Attribution|LicenseShortName|LicenseUrl",
  }, signal, fetchUpstream);
  const info = payload.query?.pages?.[0]?.imageinfo?.[0];
  const metadata = info?.extmetadata;
  const license = textOnly(metadata?.LicenseShortName?.value);
  const author = textOnly(metadata?.Attribution?.value || metadata?.Artist?.value);
  const freelyLicensed = /^CC BY(?:-SA)? \d/i.test(license);
  // Only show photos with a supported license and any credit that license needs.
  if (!freelyLicensed && !/^(?:CC0|Public domain)/i.test(license)) return null;
  if (freelyLicensed && !author) return null;
  const image = fromHost(info?.thumburl || info?.url, photoHosts);
  const source = fromHost(info?.descriptionurl, ["commons.wikimedia.org"]);
  if (!image || !source) return null;
  return { image, source, author, license, provider: "wikimedia" };
}

async function wikidataImage(item, signal, fetchUpstream) {
  const result = await query("https://www.wikidata.org/w/api.php", {
    action: "wbgetclaims", entity: item, property: "P18",
  }, signal, fetchUpstream);
  const claims = result.claims?.P18;
  if (!Array.isArray(claims)) return "";
  const claim = claims.find(item => item.rank === "preferred") ?? claims.find(item => item.rank === "normal");
  return photoFileName(claim?.mainsnak?.datavalue?.value);
}

async function wikipediaImage(name, lat, lon, signal, fetchUpstream) {
  const result = await query("https://en.wikipedia.org/w/api.php", {
    action: "query", titles: name, redirects: "1", prop: "coordinates|pageimages",
    piprop: "name", pilicense: "free",
  }, signal, fetchUpstream);
  const page = result.query?.pages?.[0];
  const coordinates = page?.coordinates?.[0];
  if (!Number.isFinite(coordinates?.lat) || !Number.isFinite(coordinates?.lon)) return "";
  const north = (coordinates.lat - lat) * 111_200;
  const east = (coordinates.lon - lon) * 111_200 * Math.cos(lat * Math.PI / 180);
  // A city can have more than one place with the same name.
  return Math.hypot(north, east) <= 350 ? photoFileName(page.pageimage) : "";
}

// Start with the known file or Wikidata item before trying a Wikipedia title.
async function findWikimediaPhoto({ item, file, name, lat, lon }, signal, fetchUpstream) {
  const attempted = new Set();
  function checkFile(candidate) {
    if (!candidate || attempted.has(candidate)) return null;
    attempted.add(candidate);
    return commonsPhoto(candidate, signal, fetchUpstream);
  }
  const directPhoto = await checkFile(file);
  if (directPhoto) return directPhoto;
  if (item) {
    const itemPhoto = await checkFile(await wikidataImage(item, signal, fetchUpstream));
    if (itemPhoto) return itemPhoto;
  }
  return name ? checkFile(await wikipediaImage(name, lat, lon, signal, fetchUpstream)) : null;
}

function normalizeName(value) {
  return value.normalize("NFKD").replace(/\p{Mark}/gu, "").toLowerCase().match(/[\p{Letter}\p{Number}]+/gu)?.join(" ") ?? "";
}

function containsName(text, name) {
  return ` ${text} `.includes(` ${name} `);
}

function flickrPhoto(result) {
  if (result.source !== "flickr" || result.category !== "photograph" || result.mature) return null;
  if (!Object.hasOwn(flickrLicenses, result.license) || !/^[1-4]\.0$/.test(result.license_version)) return null;
  const author = textOnly(result.creator);
  if (!author && (result.license === "by" || result.license === "by-sa")) return null;
  const source = fromHost(result.foreign_landing_url, ["www.flickr.com", "flickr.com"]);
  const image = typeof result.url === "string" ? result.url : "";
  // Check that the image and the source page refer to the same Flickr photo.
  const photoId = /^https:\/\/(?:www\.)?flickr\.com\/photos\/[^/]+\/(\d+)\/?$/.exec(source)?.[1];
  const imageId = /^https:\/\/(?:live|farm\d+|c\d+)\.staticflickr\.com\/\d+\/(\d+)_[a-f\d]+(?:_[a-z0-9]+)?\.(?:jpe?g|png|webp)$/i.exec(image)?.[1];
  if (!photoId || photoId !== imageId) return null;
  return { image, source, author, license: `${flickrLicenses[result.license]} ${result.license_version}`, provider: "flickr" };
}

// Require the result to match both the place name and the city.
async function findFlickrPhoto(name, city, signal, fetchUpstream) {
  const placeName = normalizeName(name);
  const cityName = normalizeName(city);
  if (!placeName || !cityName) return null;

  const endpoint = new URL("https://api.openverse.org/v1/images/");
  endpoint.search = new URLSearchParams({
    q: `"${name.replace(/["\\]/g, " ")}" "${city.replace(/["\\]/g, " ")}"`,
    source: "flickr", category: "photograph", license: Object.keys(flickrLicenses).join(","),
    mature: "false", page_size: "12",
  });
  const response = await fetchUpstream(endpoint, {
    headers: { "User-Agent": wikimediaAgent }, signal, redirect: "error",
  });
  if (!response.ok) throw new Error("Openverse request failed");
  const payload = await response.json();
  if (!Array.isArray(payload.results)) return null;

  let best = null;
  let bestRank = 0;
  for (const result of payload.results) {
    if (typeof result?.title !== "string") continue;
    const title = normalizeName(result.title);
    const tags = Array.isArray(result.tags) ? result.tags.flatMap(tag => typeof tag?.name === "string" ? [normalizeName(tag.name)] : []) : [];
    if (!containsName(title, placeName)) continue;
    if (!containsName(title, cityName) && !tags.some(tag => containsName(tag, cityName))) continue;
    const photo = flickrPhoto(result);
    if (!photo) continue;
    // Prefer images that name the place as the subject over incidental mentions.
    const rank = title === placeName || title.startsWith(`${placeName} `) ? 2 : 1;
    if (rank > bestRank) {
      best = photo;
      bestRank = rank;
    }
  }
  return best;
}

export async function findPlacePhoto(options, signal, fetchUpstream) {
  const { name, city, source } = options;
  if (source !== "flickr") {
    const primarySignal = AbortSignal.any([signal, AbortSignal.timeout(6500)]);
    const photo = await findWikimediaPhoto(options, primarySignal, fetchUpstream).catch(() => null);
    if (photo) return photo;
  }
  signal.throwIfAborted();
  if (!name || !city) return null;
  const fallbackSignal = AbortSignal.any([signal, AbortSignal.timeout(4500)]);
  const photo = await findFlickrPhoto(name, city, fallbackSignal, fetchUpstream).catch(() => null);
  signal.throwIfAborted();
  return photo;
}
