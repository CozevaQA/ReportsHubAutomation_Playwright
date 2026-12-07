import { Page, Locator } from '@playwright/test';
import { logger } from '../utils/logger';

export class LoginPage {
  private usernameInput: Locator;
  private passwordInput: Locator;
  private loginButton: Locator;
  private reasonForLogin: Locator;
  private reasonForLoginSubmitButton: Locator;
  private greenRibbon: Locator;
  private profileIcon: Locator;
  private userlist: Locator;
  private filterList: Locator;
  private userSearch: Locator;
  private selectUser: Locator;
  private threeDotMenu: Locator;
  private masquerade: Locator;
  private reasonForMasquerading: Locator;
  private signature: Locator;
  private go: Locator;

  constructor(private page: Page) {
    this.usernameInput = page.locator('#edit-name');
    this.passwordInput = page.locator('#edit-pass');
    this.loginButton = page.getByRole('button', { name: 'Log in' });
    this.reasonForLogin = page.locator('#reason_textbox');
    this.reasonForLoginSubmitButton = page.getByRole('button', { name: 'Submit' });
    this.greenRibbon = page.locator('#qt-filter-label');
    this.profileIcon = page.locator('.dropdown-trigger.tooltipped');
    this.userlist = page.locator("//ul[@id='user_menu_options']//a[text()='Users']");
    this.filterList = page.getByText('filter_list');
    this.userSearch = page.locator('input[name="search_people"]');
    //this.selectUser = page.locator("//table[@id='people_list']/tbody/tr[1]//input[@type='checkbox']");
    this.selectUser = page.locator("//table[@id='people_list']/tbody/tr[1]/td[1]//span");
    this.threeDotMenu = page.getByText('more_vert');
    this.masquerade = page.getByText('Masquerade');
    this.reasonForMasquerading = page.locator('#edit-masquerade-reason-field');
    this.signature = page.locator('#edit-drsign');
    this.go = page.getByRole('button', { name: 'Go' });
  }

  async goto() {
    logger.info('Loading application home page');
    await this.page.goto('/');
  }

  async login(username: string, password: string) {
    logger.info('Filling login credentials');
    await this.usernameInput.fill(username);
    await this.passwordInput.fill(password);
    logger.info('Clicking login button');
    await this.loginButton.click();
  }

  async reasonforLogin(RM: string, customer: string) {
    const customerDropdown = this.page.locator('#select-customer');
    logger.info(`Selecting customer: ${customer}`);
    await customerDropdown.click();
    await customerDropdown.selectOption({ label: customer });
    logger.info('Filling reason for login');
    await this.reasonForLogin.fill(RM);
    logger.info('Submitting reason for login');
    await this.reasonForLoginSubmitButton.click();
  }

  async searchUser(){
    await this.greenRibbon.click({ trial: true });
    await this.profileIcon.click();
    await this.userlist.click();
    await this.filterList.click();
    await this.userSearch.fill('AutomationTestUser_CozevaQA');
    await this.userSearch.press('Enter');
  }

  async masqueradeUser(reason: string, signature: string) {
    await this.selectUser.click();
    await this.threeDotMenu.click();
    await this.masquerade.click();
    await this.reasonForMasquerading.fill(reason);
    await this.signature.fill(signature);
    await this.go.click();
  }
}