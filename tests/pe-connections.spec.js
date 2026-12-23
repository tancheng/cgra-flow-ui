import { test, expect } from './fixtures.js';

test.describe('PE Connections', () => {
  test('creates PE links when adding new CGRAs', async ({ workspacePage: page }) => {

    const peConnections = page.locator('svg .layer-pe-connections path.pe-connection');
    const initialConnectionCount = await peConnections.count();
    expect(initialConnectionCount).toBe(8);

    const rowsInput = page.getByTestId('property-multiCgraRows');
    await rowsInput.clear();
    await rowsInput.fill('5');
    await page.keyboard.press('Enter');

    const cgraNodes = page.locator('svg .layer-cgra-nodes g.cgra-node');
    await expect(cgraNodes).toHaveCount(5);

    const peNodes = page.locator('svg .layer-pe-nodes g.pe-node');
    await expect(peNodes).toHaveCount(20);

    const updatedConnectionCount = await peConnections.count();
    // 5 x 4 intra-CGRA links + 4 boundaries x 2 inter-CGRA links = 28 architectural links,
    // rendered as 56 SVG lines because each bidirectional edge is drawn twice.
    expect(updatedConnectionCount).toBe(56);
  });
});
