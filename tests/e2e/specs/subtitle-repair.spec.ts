import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Locator } from "@playwright/test";
import { openApplicationMenu, openSubtitlesMenu, selectTheme } from "../support/application-menu";

test.use({ serviceWorkers: "block" });

async function expectSavedSubtitleToFit(dialog: Locator, backup: string) {
  const saved = dialog.locator(".save-success");
  await expect(saved.locator("code")).toHaveText(backup);
  await saved.scrollIntoViewIfNeeded();
  // Fractional pixels on the outer border can round down after resizing.
  await expect(saved).toBeInViewport({ ratio: 0.99 });
  const overflow = await dialog
    .locator("main, .subtitle-column, .save-success, .save-success p, .save-success code")
    .evaluateAll((elements) =>
      elements.filter((el) => el.scrollWidth > el.clientWidth).map((el) => ({
        element: el.className || el.tagName,
        width: el.clientWidth,
        content: el.scrollWidth,
      })),
    );
  expect(overflow).toEqual([]);
}

for (const theme of ["default", "norton", "windows95"]) {
  test(`repairs subtitles automatically in ${theme} while preserving the original`, async ({
    page,
  }, testInfo) => {
    const ffmpegAvailable = spawnSync("ffmpeg", ["-version"]).status === 0;
    const ffprobeAvailable = spawnSync("ffprobe", ["-version"]).status === 0;
    test.skip(
      !ffmpegAvailable || !ffprobeAvailable,
      "Real media preview requires FFmpeg and FFprobe.",
    );

    const folderName = `Repair Lab ${theme} - Series.Season.07.Complete.1080p.WEB.x264.Dual.Audio.Multiple.Subtitles`;
    const folder = join(
      process.env["REACHCOMMANDER_E2E_MEDIA_ROOT"]!,
      folderName,
    );
    mkdirSync(folder, { recursive: true });
    const subtitlePath = join(folder, "Repair Movie.srt");
    const backupPath = join(folder, "Repair Movie_original.srt");
    // Cover both fully automatic UTF-8 and legacy text confirmation within the shared rate limit.
    const legacy = theme === "default";
    const original = Buffer.concat([
      Buffer.from("1\r\n00:00:01,000 --> 00:00:02,000\r\n", "ascii"),
      legacy ? Buffer.from([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]) : Buffer.from("Привет"),
      Buffer.from("\r\n", "ascii"),
    ]);
    writeFileSync(subtitlePath, original);
    const video = spawnSync(
      "ffmpeg",
      [
        "-nostdin",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "lavfi",
        "-i",
        "color=c=black:s=96x64:r=15:d=3",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:duration=3",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-movflags",
        "+faststart",
        join(folder, "Repair Movie.mp4"),
      ],
      { encoding: "utf8" },
    );
    expect(video.status, video.stderr).toBe(0);

    let capabilityChecks = 0;
    let starts = 0;
    let cancellations = 0;
    let simulateOutage = legacy;
    await page.route("**/api/media-previews/repair-capabilities", (route) => {
      capabilityChecks++;
      return route.fulfill({
        json:
          legacy && capabilityChecks === 1
            ? {
                enabled: true,
                available: false,
                reasonCode: "subtitle_repair_unavailable",
              }
            : { enabled: true, available: true },
      });
    });
    await page.route("**/api/media-previews/*/repair", (route) => {
      const method = route.request().method();
      if (method === "POST") starts++;
      if (method === "DELETE") {
        cancellations++;
        return route.fulfill({
          json: { state: "cancelled", stage: "Cancelled", percent: 0 },
        });
      }
      const completed = method === "GET" && starts === 2;
      if (completed && simulateOutage) {
        simulateOutage = false;
        return route.fulfill({ status: 503, json: { detail: "private worker output" } });
      }
      return route.fulfill({
        json: completed
          ? {
              state: "completed",
              stage: "Timing estimate ready",
              percent: 100,
              offsetMilliseconds: 250,
              timeScale: 1.05,
            }
          : { state: "running", stage: "Analyzing audio", percent: 35 },
      });
    });
    await page.goto("/");
    await selectTheme(page, theme);
    const panel = page.getByTestId("right-panel");
    await panel.getByTestId("source-media").click();
    const folderRow = panel.locator(`tr[data-path="/${folderName}"]`);
    await folderRow.click();
    await openSubtitlesMenu(page);
    const menuRepair = page.getByTestId("toolbar-repair-subtitles");
    await expect(menuRepair).toBeDisabled();
    await page.getByTestId("application-menu-trigger").press("Escape");
    await folderRow.dblclick();
    await panel
      .locator(`tr[data-path="/${folderName}/Repair Movie.mp4"]`)
      .click();
    await openSubtitlesMenu(page);
    await menuRepair.click();

    if (theme === "default") {
      await page.setViewportSize({ width: 390, height: 844 });
    }
    const dialog = page.getByRole("dialog", { name: "Repair subtitles" });
    const offset = dialog.getByTestId("offset-field");
    await expect(dialog.locator(".offset-controls")).toHaveCount(0);
    if (legacy) {
      await expect(dialog.getByText(/up-to-date subtitle worker/)).toBeVisible();
      await expect(offset).toHaveCount(0);
      await dialog.getByRole("button", { name: "Recheck", exact: true }).click();
      const selectEncoding = dialog.getByLabel("Source encoding");
      await selectEncoding.selectOption("windows1251");
      await expect(dialog.getByLabel("Decoded subtitle sample")).toContainText(
        "Привет",
      );
      expect(starts).toBe(0);
      await expect(
        dialog.getByRole("button", { name: "Review save" }),
      ).toHaveCount(0);

      const confirmation = page.waitForRequest(
        (request) =>
          request.method() === "PUT" &&
          request.url().endsWith("/subtitle") &&
          request.postDataJSON()?.encodingReviewed === true,
      );
      await dialog
        .getByRole("button", { name: "Confirm decoded text", exact: true })
        .click();
      expect((await confirmation).postDataJSON()).toMatchObject({
        sourceEncoding: "windows1251",
      });
    }
    await expect(
      dialog.getByRole("progressbar", {
        name: "Automatic timing repair progress",
      }),
    ).toHaveAttribute("value", "35");
    await expect(offset).toHaveCount(0);
    await dialog.getByRole("button", { name: "Cancel repair" }).click();
    await expect(dialog.getByText("Timing repair cancelled.")).toBeVisible();
    await expect(offset).toHaveCount(0);

    await dialog.getByRole("button", { name: "Retry repair" }).click();
    if (legacy) {
      await expect(dialog.getByText(/Retrying repair status/)).toBeVisible();
      await expect(dialog.getByRole("alert")).toHaveCount(0);
    }
    const save = dialog.getByRole("button", { name: "Save corrected subtitle" });
    await expect(save).toBeEnabled();
    await expect(dialog.getByLabel("Source encoding")).toBeHidden();
    await expect(dialog.getByRole("button", { name: "+100 ms" })).toHaveCount(0);
    await expect(offset).toBeHidden();
    await expect(dialog.getByText("1.050000×")).toBeVisible();
    if (theme === "default") {
      await dialog.getByText(/Adjust timing \(optional\)/).click();
      await expect(offset).toHaveValue("250");
      await offset.fill("");
      await expect(save).toBeDisabled();
      await offset.fill("350");
      await expect(save).toBeEnabled();
      await expect(offset).toBeFocused();
      await expect(offset).toHaveValue("350");
    }
    await dialog.locator(".save-review").scrollIntoViewIfNeeded();
    expect(await dialog.locator("main").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await testInfo.attach("subtitle-repair-preview", {
      body: await dialog.screenshot({
        path: testInfo.outputPath("subtitle-repair-preview.png"),
      }),
      contentType: "image/png",
    });
    expect(readFileSync(subtitlePath)).toEqual(original);
    expect(existsSync(backupPath)).toBe(false);

    await expect(
      dialog.getByText(`/${folderName}/Repair Movie_original.srt`, {
        exact: true,
      }),
    ).toBeVisible();
    await save.click();
    await expect(dialog.getByText("Corrected subtitle saved")).toBeVisible();
    expect(readFileSync(backupPath)).toEqual(original);
    expect(readFileSync(subtitlePath, "utf8")).toContain(
      theme === "default"
        ? "00:00:01,400 --> 00:00:02,450"
        : "00:00:01,300 --> 00:00:02,350",
    );
    expect(readFileSync(subtitlePath, "utf8")).toContain("Привет");
    expect(capabilityChecks).toBe(legacy ? 2 : 1);
    expect(cancellations).toBe(1);
    await expect(dialog.getByText("Subtitle saved", { exact: true })).toBeVisible();
    await expectSavedSubtitleToFit(dialog, `/${folderName}/Repair Movie_original.srt`);
    expect(starts).toBe(2);
    await expect(offset).toHaveCount(0);
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId("application-menu-trigger")).toBeFocused();

    // Reopen normally to check the manual controls against the corrected subtitle.
    if (theme === "default") {
      await openApplicationMenu(page);
      await page.getByRole("button", { name: "Logs", exact: true }).click();
      const logs = page.getByRole("dialog", { name: "Logs", exact: true });
      await expect(logs.getByText(/Could not check subtitle repair.*503/)).toBeVisible();
      await expect(logs.getByText(/repair status updates resumed/)).toBeVisible();
      await expect(logs.getByText("subtitle_saved", { exact: true }).first()).toBeVisible();
      await expect(logs).not.toContainText("private worker output");
      await expect(logs).not.toContainText("Repair Movie");
      await logs.getByRole("button", { name: "Close" }).click();
      const firstSave = readFileSync(subtitlePath);
      await panel.locator(`tr[data-path="/${folderName}/Repair Movie.mp4"]`).dblclick();
      const dialog = page.getByRole("dialog", { name: "Synchronize subtitles" });
      await expect(dialog.getByTestId("offset-field")).toHaveValue("0");
      await expect(dialog.getByText("1.050000×")).toHaveCount(0);
      await expect(
        dialog.getByText("Decoded as UTF-8. Saves use UTF-8."),
      ).toBeVisible();
      await dialog
        .getByRole("button", { name: "+100 ms", exact: true })
        .click();
      const player = dialog.locator("video");
      await player.evaluate((element: HTMLVideoElement) => {
        element.currentTime = 1.45;
        element.dispatchEvent(new Event("timeupdate"));
      });
      await expect(dialog.locator(".subtitle-overlay")).toHaveCount(0);
      await player.evaluate((element: HTMLVideoElement) => {
        element.currentTime = 1.55;
        element.dispatchEvent(new Event("timeupdate"));
      });
      await expect(dialog.locator(".subtitle-overlay")).toHaveText("Привет");

      await dialog.getByRole("button", { name: "Review save" }).click();
      const secondBackupName = "Repair Movie_original (2).srt";
      await expect(
        dialog.getByText(`/${folderName}/${secondBackupName}`, { exact: true }),
      ).toBeVisible();
      await dialog
        .getByRole("button", { name: "Save corrected subtitle" })
        .click();
      await expect(dialog.getByText("Corrected subtitle saved")).toBeVisible();
      await expect(dialog.getByTestId("offset-field")).toHaveValue("0");
      await expectSavedSubtitleToFit(dialog, `/${folderName}/${secondBackupName}`);
      await page.setViewportSize({ width: 320, height: 640 });
      await expectSavedSubtitleToFit(dialog, `/${folderName}/${secondBackupName}`);
      await testInfo.attach("subtitle-saved-phone", {
        body: await dialog.screenshot({
          path: testInfo.outputPath("subtitle-saved-phone.png"),
        }),
        contentType: "image/png",
      });
      expect(readFileSync(subtitlePath, "utf8")).toContain(
        "00:00:01,500 --> 00:00:02,550",
      );
      expect(readFileSync(join(folder, secondBackupName))).toEqual(firstSave);
      expect(readFileSync(backupPath)).toEqual(original);
      await dialog.getByRole("button", { name: "Close", exact: true }).click();
      await expect(dialog).toBeHidden();
    }
  });
}
