import { expect, Locator, Page } from "@playwright/test";
import { logger } from "../utils/logger";

export class ReportsHubPage {
    reportsHeading: Locator;
    newFolderModal: Locator;
    newFolderHeading: Locator;
    uploadFileHeading: Locator;
    noDataAvailable: Locator;
    private addFolderBtn: Locator;
    private closeFolderBtn: Locator;
    private addFileBtn: Locator;
    private folderNameInput: Locator;
    private contextSelect: Locator;
    private saveButton: Locator;
    private cancelButton: Locator;
    private fileUploadInput: Locator;
    private uploadButton: Locator;
    private uploadModalWrapperOpen: Locator;
    private uploadInProgressMessage: Locator;
    private maxFilesMessage: Locator;
    private filter: Locator;
    private fileNameInputFilter: Locator;
    private yearInputFilter: Locator;
    private yearOptions: Locator;
    private typeInputFilter: Locator;
    private typeOptions: Locator;
    private applyFilterButton: Locator;
    private clearAllFiltersButton: Locator;
    uploadFileModal: Locator;

    constructor(private page: Page) {
        this.reportsHeading = page.getByText('Reports Hub', { exact: true });
        this.addFolderBtn = page.locator('.add-folder:visible').first();
        this.closeFolderBtn = page.locator('.modal-footer').getByText('Cancel', { exact: true });
        this.addFileBtn = page.locator('.add-file:visible').first();
        this.newFolderModal = page.locator('.modal-overlay');
        this.uploadFileModal = page.locator('.modal-overlay');
        this.newFolderHeading = page.locator('.modal-header-content');
        this.uploadFileHeading = page.locator('.modal-header-content');
        this.noDataAvailable = page.getByText('No data available', { exact: true });
        this.folderNameInput = page.locator('.folder-name-input:visible').first();
        this.contextSelect = page.locator('input.select-dropdown:visible').first();
        this.saveButton = page.getByText('Save', { exact: true });
        this.cancelButton = page.getByText('Cancel', { exact: true });
        this.fileUploadInput = page.locator(
            '#file-upload input.file_upload_attachment[type="file"]:visible').last();
        this.uploadButton = page.locator(
            "//a[@data-index='confirm']//div[@class='reports-hub-button' and text()='Upload']"
        );
        this.uploadModalWrapperOpen = page.locator('.cozeva-prompt.upload-file-modal-wrapper.open');
        this.uploadInProgressMessage = page.getByText('Please wait until uploading is complete.', { exact: true });
        this.maxFilesMessage = page.getByText('You are not allowed to upload more than 10 file(s).', { exact: true });
        this.filter = page.getByText('filter_list');
        this.fileNameInputFilter = page.getByTitle('File Name');
        const yearFilter = page.getByText('Year:', { exact: true }).locator('xpath=..');
        this.yearInputFilter = yearFilter.locator('input.select-dropdown');
        this.yearOptions = yearFilter.locator('ul[id^="select-options-"] li');
        const typeFilter = page.getByText('Type:', { exact: true }).locator('xpath=..');
        this.typeInputFilter = typeFilter.locator('input.select-dropdown');
        this.typeOptions = typeFilter.locator('ul[id^="select-options-"] li');
        this.applyFilterButton = page.getByText('Apply', { exact: true });
        this.clearAllFiltersButton = page.getByText('Clear All', { exact: true });
    }

    getPage(): Page {
        return this.page;
    }

    async clickAddFolder() {
        logger.info('Opening the "New Folder" modal.');
        await this.addFolderBtn.click({ trial: true });
        await this.addFolderBtn.click();
    }
    async clickCloseFolder() {
        logger.info('Closing the active modal.');
        await this.closeFolderBtn.click({ trial: true });
        await this.closeFolderBtn.click();
    }

    async createFolder() {
        const now = new Date();
        const timestamp = now.toISOString()
            .replace(/[-:TZ.]/g, '')
            .slice(0, 14);
        const folderName = `AutomationTestFolder_${timestamp}`;

        logger.info(`Creating folder: ${folderName}`);
        await this.folderNameInput.fill(folderName);
        await this.contextSelect.click();
        await this.page.locator('span', { hasText: 'Group 0' }).click();
        await this.saveButton.click({ trial: true });
        await this.saveButton.click();
        return folderName;
    }

    getSuccessToast(): Locator {
        return this.page.getByText('New folder created successfully!', { exact: true });
    }

    getFolderNameInput(): Locator {
        return this.folderNameInput;
    }

    getFolderNameLabel(): Locator {
        return this.page.locator('span.title.required').filter({
            hasText: 'Name of folder',
        });
    }

    getOrganizationProviderLabel(): Locator {
        return this.page.locator('span.title.required').filter({
            hasText: 'Organization/Provider',
        });
    }

    getFolderNameHint(): Locator {
        return this.page.locator('.folder-name-error.grey-text')
    }

    getContextSelect(): Locator {
        return this.contextSelect;
    }

    getCancelButton(): Locator {
        return this.cancelButton;
    }

    getSaveButton(): Locator {
        return this.saveButton;
    }

    getFolderByName(folderName: string): Locator {
        return this.page.getByText(folderName, { exact: true });
    }

    getTotalFolderEntries(): Locator {
        return this.page.locator('.folder-rows > div.each-row:visible');
    }

    async searchFolder(folderName: string) {
        logger.info(`Searching for folder: ${folderName}`);
        const folderSearchInput = this.page.locator('.directory-search:visible').first();
        await folderSearchInput.fill(folderName);
    }

    getFolderCountLabel(): Locator {
        return this.page.locator('span.root-dir-count:visible').first();
    }

    getOpenedFolderByName(folderName: string): Locator {
       return this.page.locator(".title").filter({ hasText: folderName });
}

    getChangeAccessButton(): Locator {
        return this.page.getByText('edit', { exact: true }).first();
    }

    getChangeAccessHeading(): Locator {
        return this.page.getByText('Change access', { exact: true });
    }

    getAccessOrganizationProviderLabel(): Locator {
        return this.page.locator('span.title.required').filter({
            hasText: 'Organization/Provider',
        }).last();
    }

    getAccessContextSelect(): Locator {
        return this.page.locator('input.select-dropdown:visible').last();
    }

    getAccessContextSelectWrapper(): Locator {
        return this.getAccessContextSelect()
            .locator('xpath=ancestor::div[contains(@class,"select-wrapper")][1]');
    }

    getAccessOptions(): Locator {
        return this.page.locator('ul[id^="select-options-"]:visible li');
    }

    getAccessOption(option: string): Locator {
        return this.getAccessOptions().filter({ hasText: option });
    }

    getAccessSearchInput(): Locator {
        return this.page.locator('input[placeholder^="Search "]:visible').last();
    }

    getAccessSearchResult(value: string): Locator {
        return this.page.getByText(value, { exact: false }).last();
    }

    getAccessDeleteButton(): Locator {
        return this.page.locator('.modal-content.share-folder-modal-content')
            .locator('td')
            .getByText('delete', { exact: true }).first();
    }

    getAccessTableHeader(header: string): Locator {
        return this.page.locator('.modal-content.share-folder-modal-content')
            .locator('th')
            .filter({ hasText: header });
    }

    getAccessRowByOrganization(value: string): Locator {
        return this.page.locator('.modal-content.share-folder-modal-content tbody tr')
            .filter({ hasText: value });
    }

    getAccessOrganizationProviderCell(value: string): Locator {
        return this.getAccessRowByOrganization(value)
            .locator('td')
            .filter({ hasText: value });
    }

    getAccessDeleteButtonForOrganization(value: string): Locator {
        return this.getAccessRowByOrganization(value)
            .getByText('delete', { exact: true });
    }

    getAccessSaveButton(): Locator {
        return this.page.getByText('Save', { exact: true }).last();
    }

    async selectAccessOption(option: string) {
        if (!(await this.getAccessOptions().first().isVisible())) {
            await this.getAccessContextSelect().click();
        }
        await this.getAccessOption(option).click();
    }

    async searchAccessValue(value: string) {
        const searchInput = this.getAccessSearchInput();
        await searchInput.waitFor({ state: 'visible' });
        await searchInput.click();
        await searchInput.fill(value);
    }

    getTableColumnHeaders(): Locator {
        return this.page.locator('#reports_hub_files_list th[aria-label]:not([aria-label*="Empty Header"])');
    }

    getColumnHeaderByName(columnName: string): Locator {
        return this.page.locator('#reports_hub_files_list th').filter({ hasText: columnName });
    }

    getSelectedFileByName(fileName: string): Locator {
        return this.page
            .locator('.file-attachment-wrapper.new-upload-form-wrapper:visible')
            .locator('ul.collection.files li.file_row a.title')
            .filter({ hasText: fileName });
    }

    getSelectedFiles(): Locator {
        return this.page
            .locator('.file-attachment-wrapper.new-upload-form-wrapper:visible')
            .locator('ul.collection.files li.file_row a.title');
    }

    getUploadedFileByName(fileName: string): Locator {
        return this.page
            .locator('.filename_pt')
            .filter({ hasText: fileName });
    }

    getTopUploadedFile(): Locator {
        return this.page.locator('#reports_hub_files_list tbody tr .filename_pt:visible').first();
    }

    getUploadedFileRowByName(fileName: string): Locator {
        return this.page
            .locator('#reports_hub_files_list tbody tr')
            .filter({ has: this.getUploadedFileByName(fileName) });
    }

    getUploadedFileDataCells(fileName: string): Locator {
        return this.getUploadedFileRowByName(fileName).locator(
            'td.filename_pt, td.type_pt, td.size_pt, td.published_pt, td.downloads_pt',
        );
    }

    getDownloadButtonForFile(fileName: string): Locator {
        return this.getUploadedFileRowByName(fileName).getByText('file_download', { exact: true });
    }

    getDeleteButtonForFile(fileName: string): Locator {
        return this.getUploadedFileRowByName(fileName).getByText('delete', { exact: true });
    }

    getDeleteConfirmationButton(): Locator {
        return this.page.getByText('Delete', { exact: true }).last();
    }

    getNoDownloadsForFile(fileName: string): Locator {
        return this.getUploadedFileRowByName(fileName).getByText('No downloads', { exact: true });
    }

    getDownloaderForFile(fileName: string): Locator {
        return this.getUploadedFileDataCells(fileName).nth(4)
            .locator('text=/\\S+/');
    }

    getViewMoreForFile(fileName: string): Locator {
        return this.getUploadedFileRowByName(fileName).getByText('+ view more', { exact: true });
    }

    getAllDownloadsHeading(): Locator {
        return this.page.getByText('All Downloads', { exact: true });
    }

    getAllDownloadsFileName(fileName: string): Locator {
        return this.page.getByText(fileName, { exact: true }).last();
    }

    getAllDownloadsCloseButton(): Locator {
        return this.page.locator('.close-btn[data-index="cancel"]:visible')
            .getByText('clear', { exact: true });
    }

    async downloadFile(fileName: string) {
        logger.info(`Starting file download for: ${fileName}`);
        const downloadPromise = this.page.waitForEvent('download');
        await this.getDownloadButtonForFile(fileName).click();
        return downloadPromise;
    }

    async deleteFile(fileName: string) {
        logger.info(`Deleting file: ${fileName}`);
        await this.getDeleteButtonForFile(fileName).click();
        await expect(this.getDeleteConfirmationButton()).toBeVisible();
        await this.getDeleteConfirmationButton().click();
    }

    getDisplayedFileRows(): Locator {
        return this.page.locator('#reports_hub_files_list tbody tr .filename_pt:visible');
    }

    getDisplayedFileTableRows(): Locator {
        return this.page.locator('#reports_hub_files_list tbody tr:visible');
    }

    async getDisplayedFileTypeCells(): Promise<Locator> {
        const headers = this.page.locator('#reports_hub_files_list thead th');
        const headerCount = await headers.count();
        let typeColumnIndex = -1;

        for (let index = 0; index < headerCount; index++) {
            const headerText = (await headers.nth(index).textContent() ?? '').trim();
            const ariaLabel = await headers.nth(index).getAttribute('aria-label') ?? '';
            if (headerText === 'Type' || ariaLabel === 'Type') {
                typeColumnIndex = index;
                break;
            }
        }

        if (typeColumnIndex === -1) {
            throw new Error('The Reports Hub Type column was not found.');
        }

        return this.getDisplayedFileTableRows().locator('td').nth(typeColumnIndex);
    }

    getNoMatchingRecordsMessage(): Locator {
        return this.page.getByText('No matching records found', { exact: true });
    }

    getDuplicateFileMessage(fileName: string): Locator {
        return this.page.getByText(
            `${fileName} file(s) are duplicates and are not uploaded`,
            { exact: true },
        );
    }

    getMaxFilesMessage(): Locator {
        return this.maxFilesMessage;
    }

    getMaxFileSizeMessage(fileName: string): Locator {
        return this.page.getByText(
            `${fileName} exceeds maximum file size limit of 20 MB`,
            { exact: true },
        );
    }

    getInvalidFileExtensionMessage(fileName: string): Locator {
        return this.page.getByText(
            new RegExp(
                `${fileName} contains invalid file extension\.\\s*Please choose file\\(s\\) with any of the following extensions: txt, doc, docx, xls, xlsx, pdf, csv`,
            ),
        );
    }

    getPaginationSummary(): Locator {
        return this.page.getByText(/^Showing \d+ to \d+(?: of many entries)?$/).last();
    }

    getNextPageButton(): Locator {
        return this.page.getByRole('button', { name: /next/i }).last();
    }

    getPreviousPageButton(): Locator {
        return this.page.getByRole('button', { name: /previous|prev/i }).last();
    }

    getUnsupportedFilenameMessage(): Locator {
        return this.page.getByText(
            'Unsupported filename. Rename the file on your device and re-upload.',
            { exact: true },
        );
    }


    async openFolder(folderName: string) {
        logger.info(`Opening folder: ${folderName}`);
        const folder = this.getFolderByName(folderName);
        await folder.click({ trial: true });
        await folder.click();
    }

    async clickAddFile() {
        logger.info('Opening the "Upload File" modal.');
        await expect(this.uploadModalWrapperOpen).toBeHidden({ timeout: 10000 });
        await this.addFileBtn.click({ trial: true });
        await this.addFileBtn.click();
        await expect(this.uploadFileHeading).toBeVisible({ timeout: 10000 });
        await this.fileUploadInput.waitFor({ state: 'visible', timeout: 10000 });
    }

    async uploadFiles(filePaths: string[]) {
        logger.info(`Uploading ${filePaths.length} file(s): ${filePaths.join(', ')}`);
        await this.selectFiles(filePaths);

        for (const filePath of filePaths) {
            const fileName = filePath.split(/[\\/]/).pop();
            if (!fileName) {
                throw new Error('The file path must include a filename.');
            }

            await this.waitForSelectedFile(fileName);
        }
    }

    async selectFiles(filePaths: string[]) {
        if (filePaths.length === 0) {
            throw new Error('At least one file path is required for upload.');
        }

        logger.info(`Setting file input for ${filePaths.length} file(s).`);
        await this.fileUploadInput.waitFor({ state: 'attached' });
        await this.fileUploadInput.setInputFiles(filePaths);
    }

    async waitForSelectedFile(fileName: string) {
        logger.info(`Waiting for selected file to appear: ${fileName}`);
        const selectedFile = this.getSelectedFileByName(fileName);
        await expect.soft(selectedFile).toHaveCount(1, { timeout: 60000 });
        await expect.soft(selectedFile).toHaveText(fileName, { timeout: 60000 });

        const fileRow = this.page
            .locator('.file-attachment-wrapper.new-upload-form-wrapper:visible')
            .locator('ul.collection.files li.file_row')
            .filter({ hasText: fileName });
        await expect.soft(fileRow.getByText('delete', { exact: true })).toBeVisible({
            timeout: 60000,
        });
    }

    async clickUploadBeforeComplete(fileName: string) {
        logger.info(`Submitting upload for ${fileName}.`);
        const selectedFile = this.getSelectedFileByName(fileName);
        await expect(selectedFile).toHaveCount(1, { timeout: 60000 });
        await expect(selectedFile).toHaveText(fileName, { timeout: 60000 });
        await this.uploadButton.click({ trial: true });
        await this.uploadButton.click();
        await expect(this.uploadInProgressMessage).toBeVisible({ timeout: 10000 });
    }

    async clickUpload() {
        logger.info('Confirming upload action.');
        await this.uploadButton.click({ trial: true });
        await this.uploadButton.click();
        await expect(this.newFolderModal).toBeHidden({ timeout: 10000 });
    }

    async clickUploadForDuplicate() {
        await this.uploadButton.click({ trial: true });
        await this.uploadButton.click();
    }

    async openFilterPanel() {
        logger.info('Opening the filter panel.');
        await this.filter.click({ trial: true });
        await this.filter.click({timeout: 3000});
    }

    async ensureFilterPanelOpen() {
        if (!(await this.fileNameInputFilter.isVisible())) {
            logger.info('Filter panel was not open; opening it before continuing.');
            await this.openFilterPanel();
        }
    }

    async clearFilenameFilter() {
        logger.info('Clearing filename filter value.');
        await this.fileNameInputFilter.clear();
    }

    async applyFilters() {
        logger.info('Applying active filters.');
        await this.applyFilterButton.click();
    }

    async filenamefilter(filename: string) {
        logger.info(`Applying filename filter: ${filename}`);
        await this.fileNameInputFilter.clear();
        await this.fileNameInputFilter.fill(filename);
        await this.applyFilterButton.click({timeout: 5000});
    }

    async clearfilters() {
        logger.info('Clearing all active filters.');
        await this.clearAllFiltersButton.click();

    }

    async openYearDropdown() {
        await this.yearInputFilter.click({timeout: 2000});
    }

    getYearOptions(): Locator {
        return this.yearOptions;
    }

    async openTypeDropdown() {
        await this.typeInputFilter.click();
    }

    getTypeOptions(): Locator {
        return this.typeOptions;
    }

    async filterByType(type: string) {
        await this.fileNameInputFilter.fill('');
        await this.typeInputFilter.click();
        await this.typeOptions.getByText(type, { exact: true }).click();
        await this.applyFilterButton.click();
    }

    async selectYear(year: string) {
        await this.yearInputFilter.click();
        await this.yearOptions.getByText(year, { exact: true }).click();
    }



}
