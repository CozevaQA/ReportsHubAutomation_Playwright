import { Locator, Page } from "@playwright/test";
import { logger } from "../utils/logger";
import { ReportsHubPage } from "./ReportsHubPage";

export class ReportsPage {
    private reports: Locator;
    private reportsHub: Locator;

    constructor(private page: Page) {
        this.reports = page.getByText('Reports');
        this.reportsHub = page.getByText('View Reports Hub');
    }

    async navigateToReportsHub() {
        logger.info('Opening Reports menu');
        await this.reports.click({ trial: true });
        await this.reports.click();
        logger.info('Clicking View Reports Hub');
        await this.reportsHub.click({ trial: true });

        const reportsPagePromise = this.page.context().waitForEvent('page');
        await this.reportsHub.click();
        const reportsPage = await reportsPagePromise;
        logger.info('Waiting for Reports Hub page to load');
        await reportsPage.waitForLoadState('domcontentloaded');

        return new ReportsHubPage(reportsPage);
    }
}