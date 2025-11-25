import express from "express";
import cors from "cors";
import playwright from "playwright";

const app = express();
app.use(cors());
app.use(express.json());

// Основен endpoint: /fetch?url=...
app.get("/fetch", async (req, res) => {
  const url = req.query.url;

  if (!url) {
    return res.status(400).json({ error: "Missing url parameter" });
  }

  let browser;
  try {
    browser = await playwright.chromium.launch({
      headless: true
    });

    const page = await browser.newPage({
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:121.0) Gecko/20100101 Firefox/121.0",
      viewport: { width: 1280, height: 720 }
    });

    await page.goto(url, { waitUntil: "networkidle", timeout: 30000 });

    // Изчакваме малко, за да се заредят lazy-load изображения
    await page.waitForTimeout(2000);

    // Пълен HTML след изпълнение на JS
    const content_html = await page.content();

    // Опит да вземем най-добрата снимка от страницата
    const image_url = await page.evaluate(() => {
      // 1) og:image
      const og = document.querySelector('meta[property="og:image"]');
      if (og && og.content) return og.content;

      // 2) twitter:image
      const tw = document.querySelector('meta[name="twitter:image"]');
      if (tw && tw.content) return tw.content;

      // 3) JSON-LD image
      const scripts = document.querySelectorAll(
        'script[type="application/ld+json"]'
      );
      for (const s of scripts) {
        try {
          const data = JSON.parse(s.textContent);
          if (data.image) {
            if (typeof data.image === "string") return data.image;
            if (Array.isArray(data.image)) return data.image[0];
          }
        } catch (e) {}
      }

      // 4) всички <img>, търсим най-голямата по ширина
      const images = [...document.querySelectorAll("img")];
      let best = null;
      let bestScore = 0;

      for (const img of images) {
        const src =
          img.currentSrc ||
          img.src ||
          img.getAttribute("data-src") ||
          img.getAttribute("data-original") ||
          img.getAttribute("data-lazy-src");

        if (!src) continue;

        const w = img.naturalWidth || img.width || 0;
        const h = img.naturalHeight || img.height || 0;
        const area = w * h;

        if (area > bestScore) {
          bestScore = area;
          best = src;
        }
      }

      return best || null;
    });

    await browser.close();

    return res.json({
      content_html,
      image: image_url
    });
  } catch (err) {
    if (browser) {
      try {
        await browser.close();
      } catch (e) {}
    }

    console.error("Headless error:", err);
    return res.status(500).json({
      error: "Failed to fetch",
      details: err.toString()
    });
  }
});

const port = process.env.PORT || 3000;
app.listen(port, () => {
  console.log("Headless scraper running on port " + port);
});
