/** @type {import('astro').AstroUserConfig} */
export default {
  output: "static",
  compressHTML: true,
  build: {
    assets: "_assets",
    inlineStylesheets: "always",
  },
};
