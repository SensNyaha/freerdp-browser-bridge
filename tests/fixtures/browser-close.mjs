/** Close only browsers launched and owned by a test, after their contexts join. */
export async function closeOwnedBrowser(browser) {
  if (!browser) return;
  const failures = [];
  try {
    for (const context of browser.contexts()) {
      try {
        await context.close();
      } catch (error) {
        failures.push(error);
      }
    }
  } catch (error) {
    failures.push(error);
  }
  try {
    await browser.close();
  } catch (error) {
    failures.push(error);
  }
  if (failures.length === 1) throw failures[0];
  if (failures.length > 1)
    throw new AggregateError(failures, 'Owned browser cleanup failed');
}
