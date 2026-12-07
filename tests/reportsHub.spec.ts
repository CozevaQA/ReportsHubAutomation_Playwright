import { expect as playwrightExpect, test, type Page } from "@playwright/test";
import ExcelJS from "exceljs";
import path from "path";
import { LoginPage } from "../src/pages/LoginPage";
import { ReportsPage } from "../src/pages/ReportsPage";
import { config } from "../src/config/config";
import { logger } from "../src/utils/logger";

const contextsFile = path.resolve(__dirname, '../assets/Contexts.xlsx');
let activeSoftFailureCapture: (() => Promise<void>) | undefined;

function wrapSoftExpectation<T extends object>(expectation: T): T {
    return new Proxy(expectation, {
        get(target, property, receiver) {
            const value = Reflect.get(target, property, receiver);

            if (property === 'not' && value && typeof value === 'object') {
                return wrapSoftExpectation(value);
            }

            if (typeof value !== 'function') {
                return value;
            }

            return (...args: unknown[]) => {
                const errorsBeforeMatcher = test.info().errors.length;
                const result = value.apply(target, args);
                const captureIfFailed = async () => {
                    if (
                        activeSoftFailureCapture &&
                        test.info().errors.length > errorsBeforeMatcher
                    ) {
                        await activeSoftFailureCapture();
                    }
                };

                if (result && typeof result.then === 'function') {
                    return result.then(async (resolved: unknown) => {
                        await captureIfFailed();
                        return resolved;
                    });
                }

                void captureIfFailed();
                return result;
            };
        },
    });
}

const originalSoftExpect = playwrightExpect.soft;
const expect = new Proxy(playwrightExpect, {
    get(target, property, receiver) {
        if (property === 'soft') {
            return (actual: unknown, message?: string) =>
                wrapSoftExpectation(originalSoftExpect(actual, message));
        }

        return Reflect.get(target, property, receiver);
    },
}) as typeof playwrightExpect;

async function stepWithFailureScreenshot<T>(
    page: Page,
    title: string,
    body: () => Promise<T>,
): Promise<T> {
    const errorsBeforeStep = test.info().errors.length;
    let screenshotCaptured = false;

    const captureScreenshot = async () => {
        screenshotCaptured = true;
        await test.info().attach(`step-screenshot-${title}`, {
            body: await page.screenshot(),
            contentType: 'image/png',
        });
    };

    activeSoftFailureCapture = captureScreenshot;

    try {
        return await test.step(title, body);
    } catch (error) {
        await captureScreenshot();
        throw error;
    } finally {
        if (!screenshotCaptured && test.info().errors.length > errorsBeforeStep) {
            await captureScreenshot();
        }
        activeSoftFailureCapture = undefined;
    }
}

async function readAccessInputs(): Promise<Array<{ context: string; searchValue: string }>> {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(contextsFile);
    const worksheet = workbook.worksheets[0];

    if (!worksheet) {
        throw new Error('No worksheet found in assets/Contexts.xlsx.');
    }

    const rows: Array<{ context: string; searchValue: string }> = [];
    worksheet.eachRow((row, rowNumber) => {
        if (rowNumber === 1) {
            return;
        }

        const context = row.getCell(1).text.trim();
        const searchValue = row.getCell(2).text.trim();
        if (context && searchValue) {
            rows.push({ context, searchValue });
        }
    });

    return rows;
}

test('Reports Hub workflow', async ({ page }) => {
    let screenshotPage = page;
    const step = <T>(title: string, body: () => Promise<T>) =>
        stepWithFailureScreenshot(screenshotPage, title, body);

    logger.info(`Starting workflow for environment: ${config.env}`);

    await step('Login', async () => {
        logger.info('Step: Login - opening application and authenticating user.');
        const loginPage = new LoginPage(page);
        await loginPage.goto();
        await loginPage.login(config.username, config.password);
        await page.locator('#reason_textbox').waitFor({ state: 'visible' });
        await loginPage.reasonforLogin(config.refRM, config.customer);
        logger.info('Step: Login - authentication completed successfully.');
    });

    const reportsPage = new ReportsPage(page);
    const reportsHubPage = await step('Navigate to Reports Hub', async () => {
        logger.info('Step: Navigate to Reports Hub - opening the Reports module.');
        const reportsHubPage = await reportsPage.navigateToReportsHub();
        logger.info('Step: Navigate to Reports Hub - page loaded successfully.');
        await expect(reportsHubPage.reportsHeading).toBeVisible();
        screenshotPage = reportsHubPage.getPage();
        return reportsHubPage;
    });

    await step('Open the "New Folder" modal', async () => {
        logger.info('Step: Create folder modal - opening add folder dialog.');
        await reportsHubPage.clickAddFolder();
        await expect(reportsHubPage.newFolderModal).toBeVisible();
        await expect.soft(reportsHubPage.newFolderHeading).toHaveText('New Folder');
        logger.info('Step: Create folder modal - validation passed.');
    });

    await step('Verify all elements in the "New Folder" modal', async () => {
        logger.info('Step: New Folder modal validation - checking all required controls.');
        await expect.soft(reportsHubPage.getFolderNameLabel()).toHaveText('Name of folder');
        await expect.soft(reportsHubPage.getFolderNameInput()).toBeVisible();
        await expect.soft(reportsHubPage.getFolderNameHint()).toHaveText(
            /^\s*Please provide valid Folder name \(can contain letters, digits or underscores\)\s*$/,
        );
        await expect.soft(reportsHubPage.getOrganizationProviderLabel())
            .toHaveText('Organization/Provider');
        await expect.soft(reportsHubPage.getContextSelect()).toBeVisible();
        await expect.soft(reportsHubPage.getCancelButton()).toBeVisible();
        await expect.soft(reportsHubPage.getSaveButton()).toBeVisible();

        await reportsHubPage.clickCloseFolder();
        logger.info('Step: New Folder modal validation - completed.');

    });

     const folderName = await test.step('Create and verify folder', async () => {
        await reportsHubPage.clickAddFolder();
         const folderName = await reportsHubPage.createFolder();
         await expect.soft(reportsHubPage.getSuccessToast()).toBeVisible();
         await expect(reportsHubPage.getFolderByName(folderName)).toBeVisible();
         return folderName;
     });

    //const folderName = 'AutomationTestFolder_20260828132028';

    await step('Verify total number of folders created', async () => {
        logger.info('Step: Folder count - validating the folder summary.');
        const folderCountText = await reportsHubPage.getFolderCountLabel().textContent() ?? '';
        const folderCount = Number(folderCountText.trim());
        const totalFolderCount = await reportsHubPage.getTotalFolderEntries().count();
        expect(totalFolderCount).toBe(folderCount);
        logger.info(`Step: Folder count - found ${totalFolderCount} visible folders matching the label count ${folderCount}.`);
    });

    await step('Search for the created folder', async () => {
        logger.info(`Step: Search folder - locating folder '${folderName}'.`);
        await reportsHubPage.searchFolder(folderName);
        await expect(reportsHubPage.getFolderByName(folderName)).toBeVisible();
        logger.info(`Step: Search folder - folder '${folderName}' is visible.`);
    });

    await step('Open folder and verify folder name', async () => {
        logger.info(`Step: Open folder - opening '${folderName}'.`);
        await reportsHubPage.openFolder(folderName);
        await expect(reportsHubPage.getOpenedFolderByName(folderName)).toBeVisible();
        logger.info(`Step: Open folder - folder '${folderName}' opened successfully.`);
    });

    await step('Validate table column names', async () => {
        logger.info('Step: Table validation - checking column headers and empty-state message.');
        const columnNames = ['Filename', 'Type', 'Size', 'Published', 'Downloads'];
        const actualColumnCount = await reportsHubPage.getTableColumnHeaders().count();
        await expect.soft(actualColumnCount).toBe(columnNames.length);

        if (actualColumnCount === columnNames.length) {
            for (const columnName of columnNames) {
                await expect.soft(reportsHubPage.getColumnHeaderByName(columnName)).toBeVisible();
            }
        }
        await expect.soft(reportsHubPage.noDataAvailable).toBeVisible();
        logger.info('Step: Table validation - column structure validated.');
    });

    await step('Open the "Upload File" modal', async () => {
        logger.info('Step: Upload modal - opening file upload dialog.');
        await reportsHubPage.clickAddFile();
        await expect.soft(reportsHubPage.uploadFileModal).toBeVisible();
        await expect.soft(reportsHubPage.uploadFileHeading).toHaveText('Upload file');
        await reportsHubPage.clickCloseFolder();
        logger.info('Step: Upload modal - modal opened and closed as expected.');
    });

    await step('Upload a single TXT file', async () => {
        const fileNames = ['sample_1KB.txt'];
        logger.info(`Step: Upload file - starting TXT upload for '${fileNames[0]}'.`);
        await page.waitForTimeout(1000);
        await reportsHubPage.clickAddFile();
        await reportsHubPage.uploadFiles([
            path.resolve(__dirname, `../assets/file_upload/txt/${fileNames[0]}`),
        ]);
        await reportsHubPage.clickUpload();
        await expect.soft(reportsHubPage.getUploadedFileByName(fileNames[0])).toBeVisible();
        await expect.soft(reportsHubPage.getTopUploadedFile()).toHaveText(fileNames[0]);
        logger.info(`Step: Upload file - TXT upload for '${fileNames[0]}' completed.`);
    });

    await step('Verify uploaded file data and actions', async () => {
        const fileName = 'sample_1KB.txt';
        const fileRow = reportsHubPage.getUploadedFileRowByName(fileName);
        const fileDataCells = reportsHubPage.getUploadedFileDataCells(fileName);

        await expect.soft(fileRow).toBeVisible();
        await expect.soft(fileDataCells).toHaveCount(5);
        await expect.soft(fileDataCells.nth(0)).toHaveText(fileName);

        for (let columnIndex = 1; columnIndex < 5; columnIndex++) {
            await expect.soft(fileDataCells.nth(columnIndex)).not.toBeEmpty();
        }

        await expect.soft(reportsHubPage.getDownloadButtonForFile(fileName)).toBeVisible();
        await expect.soft(reportsHubPage.getDeleteButtonForFile(fileName)).toBeVisible();
    });

    await step('Upload a single DOC file', async () => {
        const fileName = 'file-sample_100kB.doc';
        await reportsHubPage.clickAddFile();
        await reportsHubPage.uploadFiles([
            path.resolve(__dirname, `../assets/file_upload/doc/${fileName}`),
        ]);
        await reportsHubPage.clickUpload();
        await expect.soft(reportsHubPage.getUploadedFileByName(fileName)).toBeVisible();
        await expect.soft(reportsHubPage.getTopUploadedFile()).toHaveText(fileName);
    });

    await step('Upload a single DOCX file', async () => {
        const fileName = 'sample_1KB.docx';
        await reportsHubPage.clickAddFile();
        await reportsHubPage.uploadFiles([
            path.resolve(__dirname, `../assets/file_upload/docx/${fileName}`),
        ]);
        await reportsHubPage.clickUpload();
        await expect.soft(reportsHubPage.getUploadedFileByName(fileName)).toBeVisible();
        await expect.soft(reportsHubPage.getTopUploadedFile()).toHaveText(fileName);
    });

    await step('Upload a single XLS file', async () => {
        const fileName = 'sample_7kb.xls';
        await reportsHubPage.clickAddFile();
        await reportsHubPage.uploadFiles([
            path.resolve(__dirname, `../assets/file_upload/xls/${fileName}`),
        ]);
        await reportsHubPage.clickUpload();
        await expect.soft(reportsHubPage.getUploadedFileByName(fileName)).toBeVisible();
        await expect.soft(reportsHubPage.getTopUploadedFile()).toHaveText(fileName);
    });

    await step('Upload a single XLSX file', async () => {
        const fileName = 'sample_1KB.xlsx';
        await reportsHubPage.clickAddFile();
        await reportsHubPage.uploadFiles([
            path.resolve(__dirname, `../assets/file_upload/xlsx/${fileName}`),
        ]);
        await reportsHubPage.clickUpload();
        await expect.soft(reportsHubPage.getUploadedFileByName(fileName)).toBeVisible();
        await expect.soft(reportsHubPage.getTopUploadedFile()).toHaveText(fileName);
    });

    await step('Upload a single PDF file', async () => {
        const fileName = 'sample_1KB.pdf';
        await reportsHubPage.clickAddFile();
        await reportsHubPage.uploadFiles([
            path.resolve(__dirname, `../assets/file_upload/pdf/${fileName}`),
        ]);
        await reportsHubPage.clickUpload();
        await expect.soft(reportsHubPage.getUploadedFileByName(fileName)).toBeVisible();
        await expect.soft(reportsHubPage.getTopUploadedFile()).toHaveText(fileName);
    });

    await step('Upload a single CSV file', async () => {
        const fileName = 'sample_1KB.csv';
        await reportsHubPage.clickAddFile();
        await reportsHubPage.uploadFiles([
            path.resolve(__dirname, `../assets/file_upload/csv/${fileName}`),
        ]);
        await reportsHubPage.clickUpload();
        await expect.soft(reportsHubPage.getUploadedFileByName(fileName)).toBeVisible();
        await expect.soft(reportsHubPage.getTopUploadedFile()).toHaveText(fileName);
    });

    await step('Upload multiple files', async () => {
        const files = [
            { folder: 'txt', name: 'sample_5KB.txt' },
            { folder: 'csv', name: 'sample_5KB.csv' },
            { folder: 'pdf', name: 'sample_5KB.pdf' },
            { folder: 'doc', name: 'file-sample_500kB.doc' },
            { folder: 'docx', name: 'sample_5KB.docx' },
            { folder: 'xlsx', name: 'sample_5KB.xlsx' },
        ];

        await reportsHubPage.clickAddFile();
        await reportsHubPage.uploadFiles(
            files.map(({ folder, name }) =>
                path.resolve(__dirname, `../assets/file_upload/${folder}/${name}`)),
        );
        await reportsHubPage.clickUpload();

        for (const { name } of files) {
            await expect.soft(reportsHubPage.getUploadedFileByName(name)).toBeVisible();
        }
    });

    await step('Verify a file exceeding the maximum size is rejected', async () => {
        const fileName = '30mb.doc';
        await reportsHubPage.clickAddFile();
        await reportsHubPage.selectFiles([
            path.resolve(__dirname, `../assets/file_upload/doc/${fileName}`),
        ]);
        await expect.soft(reportsHubPage.getMaxFileSizeMessage(fileName)).toHaveText(
            `${fileName} exceeds maximum file size limit of 20 MB`,
        );
        await reportsHubPage.clickCloseFolder();
    });

    await step('Verify a file with an unsupported extension is rejected', async () => {
        const fileName = 'test-report.html';
        await reportsHubPage.clickAddFile();
        await reportsHubPage.selectFiles([
            path.resolve(__dirname, `../assets/file_upload/txt/${fileName}`),
        ]);
        await expect.soft(reportsHubPage.getInvalidFileExtensionMessage(fileName)).toHaveText(
            new RegExp(
                `${fileName} contains invalid file extension\.\\s*Please choose file\\(s\\) with any of the following extensions: txt, doc, docx, xls, xlsx, pdf, csv`,
            ),
        );
        await reportsHubPage.clickCloseFolder();
    });

    await step('Upload file with a long filename', async () => {
        const fileName = 'very_long_reports_hub_filename_for_upload_validation_with_many_characters_and_underscores.txt';
        const filePath = path.resolve(__dirname, `../assets/file_upload/txt/${fileName}`);

        await reportsHubPage.clickAddFile();
        await reportsHubPage.uploadFiles([filePath]);
        await reportsHubPage.clickUpload();
        await expect.soft(reportsHubPage.getUploadedFileByName(fileName)).toBeVisible();
    });

   await step('Prevent upload before large file is ready', async () => {
        const fileName = '19mb.pdf';
        await reportsHubPage.clickAddFile();
        await reportsHubPage.selectFiles([
            path.resolve(__dirname, `../assets/file_upload/pdf/${fileName}`),
        ]);
        await reportsHubPage.clickUploadBeforeComplete(fileName);
        await reportsHubPage.waitForSelectedFile(fileName);
        await reportsHubPage.clickUpload();
        await expect.soft(reportsHubPage.getUploadedFileByName(fileName)).toBeVisible();
    });

    await step('Verify upload is limited to a maximum of 10 files', async () => {
        const files = [
            { folder: 'txt', name: 'sample_100B.txt' },
            { folder: 'txt', name: 'sample_20KB.txt' },
            { folder: 'txt', name: 'sample_50KB.txt' },
            { folder: 'csv', name: 'sample.csv' },
            { folder: 'csv', name: 'sample_100B.csv' },
            { folder: 'csv', name: 'sample_20KB.csv' },
            { folder: 'csv', name: 'sample_50KB.csv' },
            { folder: 'pdf', name: 'sample_100B.pdf' },
            { folder: 'pdf', name: 'sample_20KB.pdf' },
            { folder: 'pdf', name: 'sample_50KB.pdf' },
            { folder: 'docx', name: 'sample_100B.docx' },
            { folder: 'xlsx', name: 'sample_100B.xlsx' },
        ];

        await reportsHubPage.clickAddFile();
        await reportsHubPage.selectFiles(
            files.map(({ folder, name }) =>
                path.resolve(__dirname, `../assets/file_upload/${folder}/${name}`)),
        );
        await expect.soft(reportsHubPage.getSelectedFiles()).toHaveCount(10, {
            timeout: 60000,
        });

        const acceptedFileNames = await reportsHubPage.getSelectedFiles().allTextContents();
        for (const name of acceptedFileNames) {
            await reportsHubPage.waitForSelectedFile(name);
        }

        const rejectedFileCount = files.length - 10;
        await expect.soft(reportsHubPage.getMaxFilesMessage()).toHaveCount(rejectedFileCount);
        await expect.soft(reportsHubPage.getMaxFilesMessage()).toHaveText(
            Array(rejectedFileCount).fill('You are not allowed to upload more than 10 file(s).'),
        );

        await reportsHubPage.clickUpload();

        for (const name of acceptedFileNames) {
            await expect.soft(reportsHubPage.getUploadedFileByName(name)).toBeVisible();
        }
    });

    await step('Verify a file with a special character in its name is rejected', async () => {
        const fileName = '!.pdf';
        await reportsHubPage.clickAddFile();
        await reportsHubPage.selectFiles([
            path.resolve(__dirname, `../assets/file_upload/pdf/${fileName}`),
        ]);
        await expect.soft(reportsHubPage.getUnsupportedFilenameMessage()).toBeVisible();
    });

    await reportsHubPage.clickCloseFolder();

    await step('Verify a duplicate file upload is prevented', async () => {
        const fileName = 'file-sample_1MB_test.doc';
        const filePath = path.resolve(__dirname, `../assets/file_upload/doc/${fileName}`);

        await reportsHubPage.clickAddFile();
        await reportsHubPage.uploadFiles([filePath]);
        await reportsHubPage.clickUpload();
        await expect.soft(reportsHubPage.getUploadedFileByName(fileName)).toBeVisible();

        await reportsHubPage.clickAddFile();
        await reportsHubPage.uploadFiles([filePath]);
        await reportsHubPage.clickUploadForDuplicate();
        await expect.soft(reportsHubPage.getDuplicateFileMessage(fileName)).toBeVisible();
    });
    await reportsHubPage.clickCloseFolder();

    const actionFileName = 'sample_1KB.txt';

    await step('Verify file has no downloads initially', async () => {
        await expect.soft(reportsHubPage.getNoDownloadsForFile(actionFileName)).toBeVisible();
    });

    await step('Download uploaded file', async () => {
        const download = await reportsHubPage.downloadFile(actionFileName);
        await expect.soft(download.suggestedFilename()).toBe(actionFileName);
    });

    await step('Verify download details after downloading file', async () => {
        await expect.soft(reportsHubPage.getNoDownloadsForFile(actionFileName)).toBeHidden();
        await expect.soft(reportsHubPage.getViewMoreForFile(actionFileName)).toBeVisible();
    });

    await step('Open the "All Downloads" modal', async () => {
        await reportsHubPage.getViewMoreForFile(actionFileName).click();
        await expect.soft(reportsHubPage.getAllDownloadsHeading()).toBeVisible();
        await expect.soft(reportsHubPage.getAllDownloadsFileName(actionFileName))
            .toHaveText(actionFileName);
    });

    await step('Close the "All Downloads" modal', async () => {
        await reportsHubPage.getAllDownloadsCloseButton().click();
        await expect.soft(reportsHubPage.getAllDownloadsHeading()).toBeHidden();
    });

    await step('Delete uploaded file', async () => {
        await reportsHubPage.deleteFile(actionFileName);
        await expect.soft(reportsHubPage.getUploadedFileRowByName(actionFileName)).toBeHidden();
    });

    const paginationFiles = Array.from({ length: 30 }, (_, index) => ({
        folder: 'txt',
        name: `pagination_${String(index + 1).padStart(2, '0')}.txt`,
    }));
    let firstPageSummary = '';
    let firstPageFileCount = 0;
    let nextPageFileCount = 0;
    let nextPageSummary = '';

    await step('Upload files for pagination', async () => {
        for (let index = 0; index < paginationFiles.length; index += 10) {
            const batch = paginationFiles.slice(index, index + 10);

            await reportsHubPage.clickAddFile();
            await reportsHubPage.uploadFiles(
                batch.map(({ folder, name }) =>
                    path.resolve(__dirname, `../assets/file_upload/${folder}/${name}`)),
            );
            await reportsHubPage.clickUpload();

            for (const { name } of batch) {
                await expect.soft(reportsHubPage.getUploadedFileByName(name)).toBeVisible();
            }
        }
    });

    await step('Verify first page count and controls', async () => {
        firstPageSummary = await reportsHubPage.getPaginationSummary().textContent() ?? '';
        await expect.soft(firstPageSummary).toBe('Showing 1 to 40 of many entries');
        const firstPageRange = firstPageSummary?.match(/^Showing (\d+) to (\d+) of many entries$/);
        await expect.soft(firstPageRange).not.toBeNull();
        const [, firstStart, firstEnd] = firstPageRange ?? [];
        await expect.soft(Number(firstStart)).toBe(1);
        await expect.soft(Number(firstEnd)).toBe(40);
        await expect.soft(reportsHubPage.getPreviousPageButton()).toBeDisabled();
        await expect.soft(reportsHubPage.getNextPageButton()).toBeEnabled();
        firstPageFileCount = Number(firstEnd) - Number(firstStart) + 1;
        await expect.soft(await reportsHubPage.getDisplayedFileRows().count()).toBe(firstPageFileCount);
    });

    await step('Verify next page and combined count', async () => {
        await reportsHubPage.getNextPageButton().click();
        await expect.soft(reportsHubPage.getPaginationSummary()).not.toHaveText(firstPageSummary ?? '');
        nextPageSummary = await reportsHubPage.getPaginationSummary().textContent() ?? '';
        const nextPageRange = nextPageSummary?.match(/^Showing (\d+) to (\d+)$/);
        await expect.soft(nextPageRange).not.toBeNull();
        const [, nextStart, nextEnd] = nextPageRange ?? [];
        await expect.soft(Number(nextStart)).toBe(41);
        nextPageFileCount = Number(nextEnd) - Number(nextStart) + 1;
        await expect.soft(firstPageFileCount + nextPageFileCount).toBe(Number(nextEnd));
        await expect.soft(nextPageSummary).toBe(`Showing ${Number(nextStart)} to ${firstPageFileCount + nextPageFileCount}`);
        await expect.soft(reportsHubPage.getPreviousPageButton()).toBeEnabled();
        await expect.soft(await reportsHubPage.getDisplayedFileRows().count()).toBe(nextPageFileCount);
    });

    await step('Return to the first page and verify pagination state', async () => {
        await reportsHubPage.getPreviousPageButton().click();
        await expect.soft(reportsHubPage.getPaginationSummary()).toHaveText(firstPageSummary ?? '');
        await expect.soft(reportsHubPage.getPreviousPageButton()).toBeDisabled();
        await expect.soft(reportsHubPage.getNextPageButton()).toBeEnabled();
        await expect.soft(await reportsHubPage.getDisplayedFileRows().count()).toBe(firstPageFileCount);
    });

    const verifyFilenameResults = async (filename: string) => {
        await reportsHubPage.openFilterPanel();
        await reportsHubPage.filenamefilter(filename);

        await expect.configure({ soft: true }).poll(async () => {
            const files = await reportsHubPage.getDisplayedFileRows().allTextContents();
            return files.length > 0 && files.every(file =>
                file.trim().toLowerCase().includes(filename.toLowerCase())
            );
        }, {
            message: `Waiting for table to update and show only files matching "${filename}"`,
            timeout: 10000,
        }).toBe(true);

        const displayedFiles = await reportsHubPage.getDisplayedFileRows().allTextContents();
        await expect.soft(displayedFiles.length).toBeGreaterThan(0);
        for (const file of displayedFiles) {
            await expect.soft(file.trim().toLowerCase()).toContain(filename.toLowerCase());
        }
    };

    await step('Apply full filename filter and verify results', async () => {
        await verifyFilenameResults('sample_1KB.csv');
    });

    await step('Apply partial filename filter and verify results', async () => {
        await verifyFilenameResults('1KB');
    });

    await step('Apply irrelevant filename filter and verify no results', async () => {
        await reportsHubPage.openFilterPanel();
        const filename = 'no-file-matches-this-search-20260911';
        await reportsHubPage.filenamefilter(filename);
        await expect.soft(reportsHubPage.getDisplayedFileRows()).toHaveCount(0);
        await expect.soft(reportsHubPage.getNoMatchingRecordsMessage()).toBeVisible();
    });

    await step('Open Year dropdown and verify options', async () => {
        await reportsHubPage.openFilterPanel();
        await reportsHubPage.openYearDropdown();
        await expect.soft(reportsHubPage.getYearOptions()).toHaveText(['All', '2026', '2025']);
        await reportsHubPage.clearfilters();
        await reportsHubPage.applyFilters();
    });

    await step('Open Type dropdown and verify options', async () => {
        await reportsHubPage.openFilterPanel();
        await reportsHubPage.openTypeDropdown();
        await expect.soft(reportsHubPage.getTypeOptions()).toHaveText([
            'All', 'PDF', 'XLS', 'XLSX', 'CSV', 'TXT', 'DOCX', 'DOC',
        ]);
        await reportsHubPage.openYearDropdown();
        await reportsHubPage.applyFilters();
    });

    for (const type of ['PDF', 'XLS', 'XLSX', 'CSV', 'TXT', 'DOCX', 'DOC']) {
        await step(`Filter by ${type} and verify results`, async () => {
            await reportsHubPage.openFilterPanel();
            await reportsHubPage.filterByType(type);
            await expect.configure({ soft: true }).poll(async () => {
                const displayedTypes = await (await reportsHubPage.getDisplayedFileTypeCells())
                    .allTextContents();
                return displayedTypes.length > 0 && displayedTypes.every(typeText =>
                    typeText.trim().toUpperCase() === type,
                );
            }).toBe(true);
        });
    }

    const contexts = ['Group 0', 'Group 1', 'Group 2', 'Practices', 'Providers'];

    await step('Open the "Change Access" modal and verify all the elements', async () => {
        await reportsHubPage.getChangeAccessButton().click();
        await expect.soft(reportsHubPage.getChangeAccessHeading()).toHaveText('Change access');
        await expect.soft(reportsHubPage.getAccessOrganizationProviderLabel())
            .toHaveText('Organization/Provider');
        await expect.soft(reportsHubPage.getAccessContextSelect()).toBeVisible();
        await expect.soft(reportsHubPage.getAccessContextSelectWrapper())
            .toHaveClass(/(?:^|\s)disabled(?:\s|$)/);
        await expect.soft(reportsHubPage.getAccessTableHeader('Delete')).toHaveText('Delete');
        await expect.soft(reportsHubPage.getAccessTableHeader('Organization/Provider'))
            .toHaveText('Organization/Provider');
        await expect.soft(reportsHubPage.getAccessTableHeader('Customer')).toHaveText('Customer');
        await expect.soft(reportsHubPage.getCancelButton()).toHaveText('Cancel');
        await expect.soft(reportsHubPage.getAccessSaveButton()).toHaveText('Save');
    });

    await step('Delete existing access entry', async () => {
        await reportsHubPage.getAccessDeleteButton().click();
        await expect.soft(reportsHubPage.getAccessDeleteButton()).toHaveCount(0);
        await expect.soft(reportsHubPage.getAccessContextSelectWrapper())
            .not.toHaveClass(/(?:^|\s)disabled(?:\s|$)/);
    });

    await step('Verify "Organization/Provider" dropdown options', async () => {
        await reportsHubPage.getAccessContextSelect().click();
        await expect.soft(reportsHubPage.getAccessOptions()).toHaveText([
            'Select Context', ...contexts,
        ]);
        await reportsHubPage.getAccessContextSelect().press('Escape');
    });

    await step('Search contexts in the change Access modal', async () => {
        const accessInputs = await readAccessInputs();

        for (const { context, searchValue } of accessInputs) {
            await reportsHubPage.selectAccessOption(context);
            await expect.soft(reportsHubPage.getAccessContextSelect()).toHaveValue(context);
            await reportsHubPage.searchAccessValue(searchValue);
            await expect.soft(reportsHubPage.getAccessSearchInput()).toHaveValue(searchValue);

            const searchResult = reportsHubPage.getAccessSearchResult(searchValue);
            await expect.soft(searchResult).toBeVisible();
            await expect.soft(searchResult).toContainText(searchValue);
            await searchResult.click();

            await expect.soft(reportsHubPage.getAccessOrganizationProviderCell(searchValue))
                .toContainText(searchValue);
            await expect.soft(reportsHubPage.getAccessDeleteButtonForOrganization(searchValue))
                .toBeVisible();
        }

        await reportsHubPage.getAccessSaveButton().click();
        await expect(reportsHubPage.getChangeAccessHeading()).toBeHidden();
    });

    await step('Reopen Change Access and verify saved contexts', async () => {
        const accessInputs = await readAccessInputs();

        await reportsHubPage.getChangeAccessButton().click();
        await expect(reportsHubPage.getChangeAccessHeading()).toBeVisible();

        for (const { searchValue } of accessInputs) {
            await expect.soft(reportsHubPage.getAccessOrganizationProviderCell(searchValue))
                .toContainText(searchValue);
            await expect.soft(reportsHubPage.getAccessDeleteButtonForOrganization(searchValue))
                .toBeVisible();
        }
    });



});