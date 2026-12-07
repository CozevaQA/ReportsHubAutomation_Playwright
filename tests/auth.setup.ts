import { test as setup } from '@playwright/test';
import { LoginPage } from '../src/pages/LoginPage';
import { config } from '../src/config/config';
import { logger } from '../src/utils/logger';

const authFile = `auth-${config.env.toLowerCase()}.json`;

setup('capture trusted device cookie after manual OTP', async ({ page }) => {
  logger.info('Starting auth setup flow');
  const loginPage = new LoginPage(page);

  logger.info('Opening login page for auth setup');
  await loginPage.goto();
  logger.info('Submitting credentials for auth setup');
  await loginPage.login(config.username, config.password);

  await page.locator('#reason_textbox').waitFor({ state: 'visible', timeout: 60000 });
  logger.info('Submitting reason for login during auth setup');
  await loginPage.reasonforLogin(config.refRM, config.customer);

  await page.context().clearCookies({ name: /^SSESS/ });
  logger.info('Saving storage state to', authFile);
  await page.context().storageState({ path: authFile });
});