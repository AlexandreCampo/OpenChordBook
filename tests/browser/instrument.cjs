// Copyright (C) 2026 Alexandre Campo
// SPDX-License-Identifier: GPL-3.0-or-later
// Instrument keys are applied by the reader only; stored and exported charts stay in concert pitch.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.OPENCHORDBOOK_URL || 'http://127.0.0.1:8001';
assert.ok(['localhost', '127.0.0.1'].includes(new URL(base).hostname));
const playlist = `<a href="irealb://${encodeURIComponent('Concert study=Test Composer==Swing=C==1r34LbKcu7{C |A-7 |D-7 |G7 Z}=Swing=120=3===Instrument fixture')}">Import</a>`;
(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
  const context = await browser.newContext({ viewport: { width: 393, height: 851 }, colorScheme: 'light', acceptDownloads: true });
  const page = await context.newPage(); page.setDefaultTimeout(10000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const chords = () => page.locator('#chart-container irr-chord').allTextContents();
  const stored = () => page.evaluate(async () => (await import('/src/storage.js')).listSongs().then((songs) => songs.map((s) => ({ key: s.raw.key, music: s.raw.music }))));
  const choose = async (value) => {
    await page.locator('#btn-chart-tools').click();
    await page.locator('#chart-instrument').selectOption(value);
    await page.getByRole('button', { name: 'Back to chart', exact: true }).click();
  };
  try {
    await page.goto(base); await page.locator('#empty-state').waitFor();
    await page.evaluate(async () => (await import('/src/storage.js')).setMeta('instrument', 'H'));
    await page.reload(); await page.locator('#empty-state').waitFor();
    assert.equal(await page.locator('#chart-instrument').inputValue(), 'C', 'Unknown saved instruments fall back to concert pitch');
    // Import while a transposing instrument is selected.
    await page.evaluate(async () => (await import('/src/storage.js')).setMeta('instrument', 'Bb'));
    await page.reload(); await page.locator('#empty-state').waitFor();
    await page.locator('#btn-library').click(); await page.locator('#tab-discover').click();
    await page.locator('#file-input').setInputFiles({ name: 'fixture.html', mimeType: 'text/html', buffer: Buffer.from(playlist) });
    await page.locator('#btn-destination-confirm').click(); await page.locator('#destination-dialog').waitFor({ state: 'hidden' });
    const concert = await stored();
    assert.equal(concert[0].key, 'C', 'Imports are stored in concert pitch');
    await page.locator('#tab-library').click(); await page.locator('.song-row').click();
    await page.locator('#chart-container irr-chord').first().waitFor({ state: 'visible' });
    assert.equal(await page.locator('#chart-key').textContent(), 'D');
    assert.equal(await page.locator('#transpose-display').textContent(), '0', 'The instrument key is the reader starting point');
    assert.equal(await page.locator('#transpose-label').textContent(), 'TRANSPOSE · B♭');
    const written = await chords();
    // B♭ at 0 reads the same as concert pitch raised two semitones.
    await choose('C');
    assert.equal(await page.locator('#chart-key').textContent(), 'C');
    assert.equal(await page.locator('#transpose-label').textContent(), 'TRANSPOSE');
    await page.locator('#btn-transpose-up').click(); await page.locator('#btn-transpose-up').click();
    assert.deepEqual(await chords(), written);
    await page.locator('#transpose-display').click();
    for (const [value, key] of [['Eb', 'A'], ['F', 'G'], ['G', 'F'], ['Bb', 'D']]) {
      await choose(value);
      assert.equal(await page.locator('#chart-key').textContent(), key, `${value} instruments read in ${key}`);
    }
    await page.locator('#btn-transpose-up').click();
    assert.equal(await page.locator('#chart-key').textContent(), 'Eb', 'Manual transposition adds to the instrument key');
    await page.locator('#transpose-display').click();
    // Export writes the saved concert chart.
    await page.locator('#btn-chart-tools').click(); await page.locator('#btn-export-chart').click();
    const download = page.waitForEvent('download'); await page.locator('#btn-export-save').click();
    const text = await fs.readFile(await (await download).path(), 'utf8');
    const exported = await page.evaluate(async (text) => (await import('/src/import.js')).parsePlaylist(text).songs.map((s) => ({ key: s.key, music: s.music })), text);
    assert.deepEqual(exported, concert, 'Exports stay in concert pitch');
    assert.deepEqual(await stored(), concert, 'Reading never rewrites the stored chart');
    await page.keyboard.press('Escape');
    // The editor and its preview work in concert pitch.
    await page.locator('#btn-library').click(); await page.locator('#tab-create').click();
    assert.equal(await page.locator('label[for="editor-key"]').textContent(), 'Key concert');
    await page.locator('#editor-chords').fill('C | G7');
    await page.locator('[data-editor-view="preview"]').click();
    assert.equal(await page.locator('#editor-preview-key').textContent(), 'C');
    page.once('dialog', (d) => d.accept()); await page.locator('#btn-editor-close').click();
    await page.locator('#btn-close-library').click();
    await page.setViewportSize({ width: 320, height: 640 });
    await page.locator('#btn-chart-tools').click();
    assert.equal(await page.locator('#chart-tools-dialog').evaluate((e) => e.scrollWidth <= e.clientWidth), true);
    await page.screenshot({ path: '/tmp/openchordbook-instrument-settings.png', animations: 'disabled' });
    await page.getByRole('button', { name: 'Back to chart', exact: true }).click();
    await page.evaluate(() => navigator.serviceWorker.ready); await context.setOffline(true); await page.reload();
    await page.locator('#chart-container irr-chord').first().waitFor({ state: 'visible' });
    assert.equal(await page.locator('#chart-instrument').inputValue(), 'Bb', 'The instrument survives offline reload');
    assert.equal(await page.locator('#chart-key').textContent(), 'D');
    assert.deepEqual(errors, []);
    console.log('PASS: instrument keys, concert-pitch import/export/editor, persistence and fallback.');
  } finally { await browser.close(); }
})().catch((e) => { console.error(e); process.exitCode = 1; });
