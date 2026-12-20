const { test } = require("node:test");
const assert = require("node:assert/strict");
const sharp = require("sharp");

const sdkPath = require.resolve("@vercel/blob");
const sdkModule =
  require.cache[sdkPath] || (require(sdkPath), require.cache[sdkPath]);
const originalExports = sdkModule.exports;
const blobs = new Map();
const base = "https://teststore.public.blob.vercel-storage.com/";
let failVariant = false;
sdkModule.exports = {
  put: async (pathname, data, options) => {
    assert.equal(options.access, "public");
    assert.equal(options.addRandomSuffix, false);
    if (failVariant && pathname.includes("/detail/")) throw new Error("failed");
    const url = `${base}${pathname}`;
    blobs.set(pathname, {
      url,
      size: data.length,
      contentType: options.contentType,
    });
    return { url };
  },
  head: async (pathname) => {
    const blob = blobs.get(pathname);
    if (!blob) throw new Error("missing");
    return blob;
  },
  del: async (urls) => {
    for (const url of Array.isArray(urls) ? urls : [urls])
      blobs.delete(new URL(url).pathname.slice(1));
  },
};
delete require.cache[require.resolve("../lib/blob-images")];
const images = require("../lib/blob-images");
const { storeBlobImageWithVariants } = require("../lib/image-variants");
const { renderReceiptPdf } = require("../lib/receipt-pdf");

test("new uploads publish original and both bounded Sharp variants to Blob", async () => {
  const data = await sharp({
    create: { width: 800, height: 600, channels: 3, background: "red" },
  })
    .png()
    .toBuffer();
  const url = await storeBlobImageWithVariants({ name: "food.png", data });
  assert.ok(images.isBlobImageUrl(url));
  assert.equal((await images.inspectBlobImage(url)).url, url);
  for (const variant of ["card", "detail"])
    assert.ok(
      blobs.has(new URL(images.variantUrl(url, variant)).pathname.slice(1)),
    );
  await images.removeBlobImage(url);
  assert.equal(blobs.size, 0);
});

test("partial uploads are removed and foreign or malformed references are rejected", async () => {
  const data = await sharp({
    create: { width: 2, height: 2, channels: 3, background: "blue" },
  })
    .png()
    .toBuffer();
  failVariant = true;
  await assert.rejects(storeBlobImageWithVariants({ name: "food.png", data }));
  failVariant = false;
  assert.equal(blobs.size, 0);
  const foreign =
    "https://other.public.blob.vercel-storage.com/images/11111111-1111-4111-8111-111111111111.png";
  assert.equal(await images.inspectBlobImage(foreign), null);
  assert.equal(
    images.isBlobImageUrl("https://example.com/images/a.png"),
    false,
  );
  assert.equal(images.isBlobImageUrl(`${foreign}?token=secret`), false);
  assert.equal(images.isBlobImageUrl(`${base}images/../bill.pdf`), false);
  await images.removeBlobImage(foreign);
  assert.equal(blobs.size, 0);
});

test("receipt PDF embeds a Blob logo without exposing the receipt as a public file", async () => {
  const data = await sharp({
    create: { width: 20, height: 20, channels: 3, background: "green" },
  })
    .png()
    .toBuffer();
  const url = await storeBlobImageWithVariants(
    { name: "logo.png", data },
    { prefix: "logo_" },
  );
  const originalFetch = global.fetch;
  global.fetch = async (requested) => {
    assert.equal(requested, url);
    return new Response(data, { status: 200 });
  };
  try {
    const pdf = await renderReceiptPdf(
      { name: "Test", address: "Street", logo: url },
      {
        billId: 1,
        tableNo: 1,
        date: new Date("2026-01-01T00:00:00Z"),
        lines: [
          {
            foodId: 1,
            foodName: "Food",
            foodSizeId: null,
            tastedId: null,
            price: 100n,
            moneyAdded: 0n,
          },
        ],
        amount: 100n,
        inputMoney: 100n,
        returnMoney: 0n,
        payType: "cash",
      },
    );
    assert.equal(pdf.subarray(0, 4).toString(), "%PDF");
    assert.match(pdf.toString("latin1"), /\/Subtype \/Image/);
  } finally {
    global.fetch = originalFetch;
    await images.removeBlobImage(url);
  }
});

process.on("exit", () => {
  sdkModule.exports = originalExports;
});
