const sdkPath = require.resolve("@vercel/blob");
const sdkModule =
  require.cache[sdkPath] || (require(sdkPath), require.cache[sdkPath]);
const files = new Map();
const base = "https://teststore.public.blob.vercel-storage.com/";

const pathname = (urlOrPathname) =>
  urlOrPathname.startsWith("https://")
    ? new URL(urlOrPathname).pathname.slice(1)
    : urlOrPathname;
const getBytes = (urlOrPathname) => files.get(pathname(urlOrPathname))?.data;

// EN: Disposable HTTP tests intercept the SDK before the API loads, so no test writes to a real Blob store.
// FI: Kertakäyttöiset HTTP-testit korvaavat SDK:n ennen API:n latausta, joten testit eivät kirjoita oikeaan Blob-tallennustilaan.
sdkModule.exports = {
  ...sdkModule.exports,
  put: async (name, data, options) => {
    const url = `${base}${name}`;
    files.set(name, {
      url,
      data: Buffer.from(data),
      contentType: options.contentType,
    });
    return { url };
  },
  head: async (name) => {
    const file = files.get(pathname(name));
    if (!file) throw new Error("Blob not found");
    return {
      url: file.url,
      size: file.data.length,
      contentType: file.contentType,
    };
  },
  del: async (values) => {
    for (const value of Array.isArray(values) ? values : [values])
      files.delete(pathname(value));
  },
};

const realFetch = global.fetch;
global.fetch = (input, options) => {
  const url = String(input);
  if (!url.startsWith(base)) return realFetch(input, options);
  const file = files.get(pathname(url));
  if (!file) return Promise.resolve(new Response(null, { status: 404 }));
  return Promise.resolve(
    new Response(file.data, {
      status: 200,
      headers: { "Content-Type": file.contentType },
    }),
  );
};

module.exports = { getBytes, files };
