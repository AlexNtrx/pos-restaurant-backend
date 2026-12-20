const { test } = require("node:test");
const assert = require("node:assert/strict");
const { MAX_UPLOAD_BYTES, validateImageFile } = require("../lib/image-upload");

const { png } = require("./image-fixture");

// Coordinates file behavior for this module.
const file = (overrides = {}) => ({
  name: "image.png",
  mimetype: "image/png",
  size: png.length,
  data: png,
  ...overrides,
});

test("image upload validation accepts signed supported images and rejects malformed inputs", () => {
  const options = { requiredMessage: "required", sizeMessage: "size" };
  assert.deepEqual(validateImageFile(file(), options), { extension: "png" });
  assert.deepEqual(validateImageFile(undefined, options), {
    error: "required",
  });
  assert.deepEqual(validateImageFile(file({ name: "image.exe" }), options), {
    error: "Only JPEG, PNG, WEBP, or GIF images are allowed",
  });
  assert.deepEqual(
    validateImageFile(file({ data: Buffer.from("spoof") }), options),
    { error: "Image contents do not match its file type" },
  );
  assert.deepEqual(
    validateImageFile(file({ size: MAX_UPLOAD_BYTES + 1 }), options),
    { error: "size" },
  );
  assert.deepEqual(validateImageFile(file({ truncated: true }), options), {
    error: "size",
  });
});
