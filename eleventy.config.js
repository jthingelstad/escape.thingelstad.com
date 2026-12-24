const htmlmin = require("html-minifier-terser");
const MarkdownIt = require("markdown-it");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { eleventyImageTransformPlugin } = require("@11ty/eleventy-img");
const { roomSlug, slugify } = require("./lib/catalog");
const { isPlayed, playedAt, summarizeRoom } = require("./lib/feed");
const { tripRoomWords } = require("./lib/trip-room-words");

function featuredEntityUrl(type, entity) {
  return `/${type}/${encodeURIComponent(entity.slug)}/`;
}

function roomsFilterUrl(type, entity) {
  return `/rooms/?${encodeURIComponent(type)}=${encodeURIComponent(entity.slug)}`;
}

module.exports = function(eleventyConfig) {
  const assetHashes = {};
  const richText = new MarkdownIt({
    html: false,
    linkify: true,
    breaks: true
  });

  eleventyConfig.addPlugin(eleventyImageTransformPlugin, {
    formats: ["webp", "auto"],
    widths: [320, 640, 960, 1280],
    fixOrientation: true,
    htmlOptions: {
      imgAttributes: {
        decoding: "async"
      }
    }
  });

  eleventyConfig.addFilter("cacheBust", (url) => {
    if (assetHashes[url]) return `${url}?v=${assetHashes[url]}`;
    const filePath = path.join(__dirname, "src", url);
    try {
      const content = fs.readFileSync(filePath);
      const hash = crypto.createHash("md5").update(content).digest("hex").slice(0, 8);
      assetHashes[url] = hash;
      return `${url}?v=${hash}`;
    } catch {
      return url;
    }
  });

  eleventyConfig.addTransform("htmlmin", async function(content) {
    if ((this.page.outputPath || "").endsWith(".html")) {
      return await htmlmin.minify(content, {
        useShortDoctype: true,
        removeComments: true,
        collapseWhitespace: true,
        minifyCSS: true,
        minifyJS: true
      });
    }
    return content;
  });

  eleventyConfig.addPassthroughCopy("src/css");
  eleventyConfig.addPassthroughCopy("src/js");
  eleventyConfig.addPassthroughCopy("src/images");
  eleventyConfig.addPassthroughCopy({ "src/robots.txt": "robots.txt" });

  eleventyConfig.addFilter("roomSlug", (room) => {
    if (!room) return "";
    if (room.slug) return room.slug;
    if (!room.date || !room.game) return "";
    return roomSlug(room.date, room.game);
  });

  eleventyConfig.addFilter("roomPath", (room) => {
    const slug = room?.slug || (room?.date && room?.game ? roomSlug(room.date, room.game) : "");
    return slug ? `/room/${slug}/` : "/";
  });

  // A played room is a feed entry and, on the pages, an h-entry published at noon UTC on its play
  // date, as in the feeds (lib/feed.js).
  eleventyConfig.addFilter("isPlayed", isPlayed);
  eleventyConfig.addFilter("playedAt", playedAt);
  // The h-entry's p-summary is the sentence its feed entry carries as summary.
  eleventyConfig.addFilter("roomSummary", (room) => summarizeRoom(room).summary);

  eleventyConfig.addFilter("formatDate", (dateStr) => {
    if (!dateStr) return "";
    const [year, month, day] = dateStr.split("-").map(Number);
    const date = new Date(year, month - 1, day);
    return date.toLocaleDateString("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric"
    });
  });

  eleventyConfig.addFilter("tripRoomWords", tripRoomWords);

  eleventyConfig.addFilter("formatLocation", (loc) => {
    if (!loc) return "";
    const parts = [...new Set([loc.city, loc.region, loc.country].filter(Boolean))];
    return parts.join(", ");
  });

  eleventyConfig.addFilter("formatTimeLeft", (val) => {
    if (val == null) return "";
    const abs = Math.abs(val);
    const mins = Math.floor(abs);
    const secs = Math.round((abs - mins) * 60);
    const suffix = val < 0 ? "over" : "left";
    return `${mins}m ${secs}s ${suffix}`;
  });

  eleventyConfig.addFilter("formatRating", (value) => {
    if (value == null || value === "") return "";
    const num = Number(value);
    if (Number.isNaN(num)) return "";
    return Number.isInteger(num) ? String(num) : num.toFixed(1);
  });

  eleventyConfig.addFilter("starRating", (value) => {
    if (value == null || value === "") return "";
    const num = Number(value);
    if (Number.isNaN(num)) return "";
    const full = Math.floor(num);
    const half = num - full >= 0.25 && num - full < 0.75 ? 1 : 0;
    const extra = num - full >= 0.75 ? 1 : 0;
    return "★".repeat(full + extra) + (half ? "½" : "");
  });

  eleventyConfig.addFilter("slugify", (value) => slugify(value));

  eleventyConfig.addFilter("entityUrl", (entity, type) => {
    if (!entity || !type) return "/rooms/";
    if (type === "theme" || type === "award") return roomsFilterUrl(type, entity);
    if (type === "list") return featuredEntityUrl(type, entity);
    return entity.featured ? featuredEntityUrl(type, entity) : roomsFilterUrl(type, entity);
  });

  eleventyConfig.addFilter("entityFilterUrl", (entity, type) => {
    if (!entity || !type) return "/rooms/";
    return roomsFilterUrl(type, entity);
  });

  eleventyConfig.addFilter("entityChipClass", (entity, type) => {
    const classes = [`entity-chip`, `entity-chip-${type}`];
    if (entity?.featured) classes.push("entity-chip-featured");
    return classes.join(" ");
  });

  eleventyConfig.addFilter("queryValue", (value) => encodeURIComponent(value || ""));

  eleventyConfig.addFilter("richText", (value) => {
    if (value == null || value === "") return "";
    return richText.render(String(value).trim());
  });

  return {
    dir: {
      input: "src",
      output: "_site",
      includes: "_includes",
      data: "_data"
    },
    templateFormats: ["njk", "md"],
    htmlTemplateEngine: "njk",
    markdownTemplateEngine: "njk"
  };
};
