const { put, head, del } = require("@vercel/blob");
const { randomUUID } = require("node:crypto");
const path = require("node:path");

const imagePath =
  /^\/images\/(?:logo_)?[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(?:jpe?g|png|webp|gif)$/i;
const contentTypes = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
};

// EN: Accept only our image namespace on a public Vercel Blob host; never fetch arbitrary saved URLs.
// FI: Hyväksy vain oma kuvahakemistomme julkisella Vercel Blob -palvelimella; älä nouda mielivaltaisia tallennettuja URL-osoitteita.
const isBlobImageUrl = (value) => {
  if (typeof value !== "string" || value.length > 500) return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      /^[a-z0-9-]+\.public\.blob\.vercel-storage\.com$/.test(url.hostname) &&
      !url.username &&
      !url.password &&
      !url.port &&
      !url.search &&
      !url.hash &&
      imagePath.test(url.pathname)
    );
  } catch {
    return false;
  }
};
// EN: Keep food and logo references separate so cleanup in one domain cannot remove another domain's image.
// FI: Pidä ruoka- ja logoviitteet erillään, jotta yhden alueen siivous ei poista toisen alueen kuvaa.
const isFoodBlobImageUrl = (value) =>
  isBlobImageUrl(value) &&
  !new URL(value).pathname.split("/").at(-1).startsWith("logo_");
const isLogoBlobImageUrl = (value) =>
  isBlobImageUrl(value) &&
  new URL(value).pathname.split("/").at(-1).startsWith("logo_");

const variantUrl = (originalUrl, variant) => {
  if (!isBlobImageUrl(originalUrl) || !["card", "detail"].includes(variant))
    return null;
  const url = new URL(originalUrl);
  url.pathname = `/images/variants/${variant}/${path.posix.basename(url.pathname)}.webp`;
  return url.href;
};

const putImage = async (file, card, detail, prefix = "") => {
  const extension = path.extname(file.name).toLowerCase();
  const filename = `${prefix}${randomUUID()}${extension}`;
  const pathname = `images/${filename}`;
  const written = [];
  try {
    const original = await put(pathname, file.data, {
      access: "public",
      addRandomSuffix: false,
      contentType: contentTypes[extension.slice(1)],
    });
    written.push(original.url);
    for (const [variant, data] of [
      ["card", card],
      ["detail", detail],
    ]) {
      const blob = await put(
        `images/variants/${variant}/${filename}.webp`,
        data,
        {
          access: "public",
          addRandomSuffix: false,
          contentType: "image/webp",
        },
      );
      written.push(blob.url);
    }
    return original.url;
  } catch (error) {
    await Promise.allSettled(written.map((url) => del(url)));
    throw error;
  }
};

// EN: Verify imported references against this store before a catalog transaction records them.
// FI: Tarkista tuonnin viitteet tästä tallennustilasta ennen kuin luettelon transaktio tallentaa ne.
const inspectBlobImage = async (url) => {
  if (!isBlobImageUrl(url)) return null;
  try {
    const blob = await head(new URL(url).pathname.slice(1));
    return blob.url === url &&
      blob.size > 0 &&
      blob.size <= 5 * 1024 * 1024 &&
      Object.values(contentTypes).includes(blob.contentType)
      ? blob
      : null;
  } catch {
    return null;
  }
};

const verifyImageReferences = async (values) => {
  for (const value of new Set(values)) {
    if (isBlobImageUrl(value) && !(await inspectBlobImage(value))) return false;
  }
  return true;
};

const removeBlobImage = async (url) => {
  if (!isBlobImageUrl(url)) return;
  const owned = await head(new URL(url).pathname.slice(1)).catch(() => null);
  if (!owned || owned.url !== url) return;
  const variants = [variantUrl(url, "card"), variantUrl(url, "detail")];
  await del([url, ...variants]);
};

module.exports = {
  isBlobImageUrl,
  isFoodBlobImageUrl,
  isLogoBlobImageUrl,
  variantUrl,
  putImage,
  inspectBlobImage,
  verifyImageReferences,
  removeBlobImage,
};
