import assert from "node:assert/strict";
import { join } from "node:path";

// Exercise the same document, response CSP and game controls that players get.
export async function exerciseRush(browser, origin, results) {
  for (const [width, height] of [
    [390, 844],
    [320, 640],
    [1366, 768],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height },
      hasTouch: width < 700,
      reducedMotion: "reduce",
      serviceWorkers: "block",
    });
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (e) => {
      if (e.text().includes("Content Security Policy")) errors.push(e.text());
    });
    const click = (action) =>
      page
        .locator(
          '[data-action="' +
            action +
            '"]:visible' +
            (action === "shut" ? ".wide" : ""),
        )
        .click();
    const capture = async (name) => {
      await page.evaluate(() => document.fonts.ready);
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
        name,
      );
      await page.screenshot({
        path: join(results, "rush-" + name + "-" + width + ".png"),
        animations: "disabled",
      });
    };
    try {
      if (width === 390) {
        await page.goto(origin);
        await page.getByTestId("landing-play").click();
        await page.waitForURL(origin + "/catalog?format=claim-the-city&rush=1");
        await page.locator(".arena-detail[data-rush], #arena-heading").first().waitFor();
      } else if (width === 320) {
        await page.goto(origin + "/play");
        await page.waitForURL(origin + "/catalog?format=claim-the-city&rush=1");
      }
      await page.goto(origin + "/play?local=1");
      await page.locator("#screen .cta").waitFor();
      await capture("title");
      await click("choose");
      await capture("modes");
      await click(width === 390 ? "duo" : "duel");
      await click("shut");
      await page.locator("#city canvas").waitFor();
      await click("zoomIn");
      await click("resetMap");
      await page.locator("#viewType").click();
      await page.locator("#viewType").click();
      await capture("board");
      const open = async (i) => {
        await page.locator("#pin" + i).click();
        await page.locator("#panel .sceneArt").waitFor();
      };
      const hunt = async (boards, double) => {
        await open(0);
        if (double) await page.locator("#double").check();
        await click("brief");
        await click("start");
        for (const [i, w] of [
          "Baca",
          "Literasi",
          "Toilet",
          "Rak",
          "Taman",
        ].entries()) {
          await page.locator("#w" + i).fill(w);
          await page.locator("#p" + i).selectOption(boards[i]);
        }
        await page.locator("#saw").check();
        await click("sendWords");
      };
      if (width === 390) {
        await hunt("11223", true);
        await page.getByText(/Wilayah dikuasai! \+2/i).waitFor();
        await click("next");
        await page.reload();
        await click("board");
        assert.equal(await page.locator("#hud strong").innerText(), "2");
        await open(1);
        await capture("album");
        await click("brief");
        await click("start");
        for (let i = 0; i < 2; i++) {
          await click("reveal");
          const target = await page.locator(".secret .big").innerText();
          await click("pose");
          assert.equal(await page.locator(".secret").count(), 0);
          await click("guess-" + target);
          if (!i) await click("round");
        }
        await click("next");
        await open(2);
        await click("brief");
        await click("start");
        await click("beginAnswers");
        await click("peek");
        await click("answer");
        const keys = {
          Senen: ["1P", "2"],
          "Pondok Labu": ["1E", "3"],
          "Stasiun Manggarai": ["6M", "2"],
          Rempoa: ["1Q", "3"],
          "Kampung Rambutan": ["7B", "2"],
          "Pasar Minggu": ["6U", "3"],
        };
        const rows = page.locator(".route:has(select)");
        assert.equal(await rows.count(), 4);
        for (const row of await rows.all()) {
          const [code, lane] = keys[await row.locator("b").innerText()];
          await row.locator("select").first().selectOption(code);
          await row.locator("select").last().selectOption(lane);
        }
        await click("grade");
        await click("next");
        await page.getByText("4 / 4 poin", { exact: true }).waitFor();
        await capture("results");
      } else if (width === 320) {
        await hunt("11223", true);
        await click("next");
        await click("shut");
        await hunt("12345", false);
        await page.getByText(/Berhasil direbut/i).waitFor();
        await click("next");
        await click("shut");
        assert.deepEqual(await page.locator("#hud strong").allInnerTexts(), [
          "0",
          "1",
        ]);
        for (let turn = 2; turn < 6; turn++) {
          await click("historyPanel");
          await click("skipTurn");
          await click("pass");
          if (turn !== 5) await click("shut");
        }
        await page.getByText("Tim Kuning menang!", { exact: true }).waitFor();
        await capture("results");
      }
      assert.deepEqual(errors, []);
    } catch (error) {
      await capture("failure");
      console.log(errors, await page.locator("body").innerText());
      throw error;
    } finally {
      await page.close();
    }
  }
}
